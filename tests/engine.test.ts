import { describe, expect, it } from 'vitest';
import {
  UNSUPPORTED_MESSAGE,
  predictCompare,
  predictObservations,
} from '../lib/engine';
import type { Observation, ScoreType, Session } from '../lib/types';

const TOTAL_SCHEME = 'jee_main_paper1_total_v1';
const SUBJECT_SCHEME = 'jee_main_paper1_subject_v1';

interface ObservationOptions {
  year?: number;
  session?: Session;
  shift?: string;
  scoreType?: ScoreType;
  marks: number;
  percentile: number;
}

function makeObservation({
  year = 2024,
  session = 'January',
  shift = 'Shift 1',
  scoreType = 'total',
  marks,
  percentile,
}: ObservationOptions): Observation {
  return {
    year,
    session,
    examDate: `${year}-${session === 'January' ? '01' : '04'}-15`,
    shift,
    scoreType,
    rawMarks: marks,
    percentile,
    source: 'Synthetic test',
    sourceQuality: 'unofficial',
    scoringSchemeId: scoreType === 'total' ? TOTAL_SCHEME : SUBJECT_SCHEME,
    observationKind: 'unofficial_estimate',
  };
}

function makeCurve(
  points: Array<[number, number]>,
  options: Omit<ObservationOptions, 'marks' | 'percentile'> = {},
): Observation[] {
  return points.map(([marks, percentile]) => makeObservation({ ...options, marks, percentile }));
}

describe('prediction engine', () => {
  it('sorts and isotonic-monotonizes observations before interpolation', () => {
    const observations = makeCurve([[120, 80], [0, 0], [80, 40], [40, 50]]);
    const original = observations.map((observation) => ({ ...observation }));

    const result = predictObservations(observations, {
      session: 'January',
      direction: 'marks_to_percentile',
      scoreType: 'total',
      value: 60,
    });

    expect(result.status).toBe('ok');
    expect(result.medianPercentile).toBe(45);
    expect(result.chartPoints.map((point) => point.marks)).toEqual([0, 40, 80, 120]);
    expect(observations).toEqual(original);
  });

  it('gives each supporting shift equal weight rather than weighting by row count', () => {
    const observations = [
      ...makeCurve([[0, 0], [40, 10], [80, 20], [120, 30]], { shift: 'Shift 1' }),
      ...makeCurve([[0, 80], [40, 90], [80, 100]], { shift: 'Shift 2' }),
    ];

    const result = predictObservations(observations, {
      session: 'January',
      direction: 'marks_to_percentile',
      scoreType: 'total',
      value: 40,
    });

    expect(result.status).toBe('ok');
    expect(result.supportingShifts).toBe(2);
    expect(result.eligibleShifts).toBe(2);
    expect(result.medianPercentile).toBe(50);
    expect(result.percentileRange).toEqual({ low: 18, high: 82 });
  });

  it('finds whole-mark inverse targets and calculates conservative gaps', () => {
    const observations = [
      ...makeCurve([[0, 0], [40, 40], [80, 80], [120, 100]], { shift: 'Shift 1' }),
      ...makeCurve([[0, 0], [40, 60], [80, 90], [120, 100]], { shift: 'Shift 2' }),
    ];

    const result = predictObservations(observations, {
      session: 'January',
      direction: 'percentile_to_marks',
      scoreType: 'total',
      value: 50,
      currentMockMarks: 40,
      datasetVersion: 'synthetic-v1',
      isDemo: true,
    });

    expect(result.status).toBe('ok');
    expect(result.shifts.map((shift) => shift.marks)).toEqual([50, 34]);
    expect(result.typicalMarks).toBe(42);
    expect(result.conservativeMarks).toBe(49);
    expect(result.typicalGap).toBe(2);
    expect(result.conservativeGap).toBe(9);
    expect(result.selectedMark).toBe(42);
    expect(result.selectedPercentile).toBe(50);
    expect(result.datasetVersion).toBe('synthetic-v1');
    expect(result.isDemo).toBe(true);
  });

  it('withholds sparse ranges and conservative targets', () => {
    const observations = makeCurve([[0, 0], [40, 50], [80, 100]]);
    const forward = predictObservations(observations, {
      session: 'January',
      direction: 'marks_to_percentile',
      scoreType: 'total',
      value: 40,
    });
    const inverse = predictObservations(observations, {
      session: 'January',
      direction: 'percentile_to_marks',
      scoreType: 'total',
      value: 50,
      currentMockMarks: 20,
    });

    expect(forward.status).toBe('ok');
    expect(forward.medianPercentile).toBe(50);
    expect(forward.percentileRange).toBeUndefined();
    expect(forward.supportingShifts).toBe(1);
    expect(forward.eligibleShifts).toBe(1);
    expect(inverse.status).toBe('ok');
    expect(inverse.typicalMarks).toBe(40);
    expect(inverse.conservativeMarks).toBeUndefined();
    expect(inverse.typicalGap).toBe(20);
    expect(inverse.conservativeGap).toBeUndefined();
  });

  it('withholds a conservative target when shift coverage is uneven', () => {
    const observations = [
      ...makeCurve([[0, 0], [40, 50], [80, 100]], { shift: 'Shift 1' }),
      ...makeCurve([[0, 0], [40, 10], [80, 20]], { shift: 'Shift 2' }),
    ];

    const result = predictObservations(observations, {
      session: 'January',
      direction: 'percentile_to_marks',
      scoreType: 'total',
      value: 90,
    });

    expect(result.status).toBe('ok');
    expect(result.supportingShifts).toBe(1);
    expect(result.eligibleShifts).toBe(2);
    expect(result.typicalMarks).toBe(72);
    expect(result.conservativeMarks).toBeUndefined();
    expect(result.shifts[1].supported).toBe(false);
  });

  it('returns the exact unsupported message for a valid but unreachable 99.9 percentile', () => {
    const observations = makeCurve([[0, 0], [40, 50], [80, 99.4]]);
    const result = predictObservations(observations, {
      session: 'January',
      direction: 'percentile_to_marks',
      scoreType: 'total',
      value: 99.9,
    });

    expect(result.status).toBe('unsupported');
    expect(result.inputValid).toBe(true);
    expect(result.message).toBe(UNSUPPORTED_MESSAGE);
    expect(result.message).toBe('Not enough historical data for this input.');
    expect(result.supportingShifts).toBe(0);
    expect(result.eligibleShifts).toBe(1);
    expect(result.shifts[0].supported).toBe(false);
  });

  it('does not extrapolate cutoff-only data or interpolate across large gaps', () => {
    const cutoffOnly = [makeObservation({ marks: 100, percentile: 90 })];
    const cutoffResult = predictObservations(cutoffOnly, {
      session: 'January',
      direction: 'marks_to_percentile',
      scoreType: 'total',
      value: 100,
    });
    expect(cutoffResult.status).toBe('ok');
    expect(cutoffResult.medianPercentile).toBe(90);
    const cutoffInverse = predictObservations(cutoffOnly, {
      session: 'January',
      direction: 'percentile_to_marks',
      scoreType: 'total',
      value: 90,
    });
    expect(cutoffInverse.status).toBe('ok');
    expect(cutoffInverse.typicalMarks).toBe(100);
    const unsupportedCutoff = predictObservations(cutoffOnly, {
      session: 'January',
      direction: 'percentile_to_marks',
      scoreType: 'total',
      value: 99,
    });
    expect(unsupportedCutoff.status).toBe('unsupported');

    const gapData = makeCurve([[0, 0], [100, 100]]);
    const gapResult = predictObservations(gapData, {
      session: 'January',
      direction: 'marks_to_percentile',
      scoreType: 'total',
      value: 50,
    });
    const inverseGapResult = predictObservations(gapData, {
      session: 'January',
      direction: 'percentile_to_marks',
      scoreType: 'total',
      value: 50,
    });
    expect(gapResult.status).toBe('unsupported');
    expect(inverseGapResult.status).toBe('unsupported');

    const exactEndpoint = predictObservations(gapData, {
      session: 'January',
      direction: 'marks_to_percentile',
      scoreType: 'total',
      value: 0,
    });
    expect(exactEndpoint.status).toBe('ok');
    expect(exactEndpoint.medianPercentile).toBe(0);
  });

  it('does not interpolate inside a large gap but preserves observed endpoints', () => {
    const observations = makeCurve([[0, 0], [100, 50], [120, 100]]);
    const beyondGap = predictObservations(observations, {
      session: 'January',
      direction: 'percentile_to_marks',
      scoreType: 'total',
      value: 75,
    });
    const insideGap = predictObservations(observations, {
      session: 'January',
      direction: 'percentile_to_marks',
      scoreType: 'total',
      value: 25,
    });
    const exactUpperEndpoint = predictObservations(observations, {
      session: 'January',
      direction: 'percentile_to_marks',
      scoreType: 'total',
      value: 50,
    });

    expect(beyondGap.status).toBe('ok');
    expect(beyondGap.typicalMarks).toBe(110);
    expect(insideGap.status).toBe('unsupported');
    expect(exactUpperEndpoint.status).toBe('ok');
    expect(exactUpperEndpoint.typicalMarks).toBe(100);
  });

  it('keeps subject score types separate and never averages them into total', () => {
    const observations = [
      ...makeCurve([[0, 0], [50, 50], [100, 100]], { scoreType: 'mathematics' }),
      ...makeCurve([[0, 0], [50, 80], [100, 100]], { scoreType: 'physics' }),
    ];
    const mathematics = predictObservations(observations, {
      session: 'January',
      direction: 'marks_to_percentile',
      scoreType: 'mathematics',
      value: 50,
    });
    const physics = predictObservations(observations, {
      session: 'January',
      direction: 'marks_to_percentile',
      scoreType: 'physics',
      value: 50,
    });
    const total = predictObservations(observations, {
      session: 'January',
      direction: 'marks_to_percentile',
      scoreType: 'total',
      value: 50,
    });

    expect(mathematics.medianPercentile).toBe(50);
    expect(physics.medianPercentile).toBe(80);
    expect(mathematics.chartPoints).toHaveLength(3);
    expect(total.status).toBe('unsupported');
    expect(total.message).toBe(UNSUPPORTED_MESSAGE);
    expect(total.chartPoints).toEqual([]);
  });

  it('compares January and April with separate session curves', () => {
    const observations = [
      ...makeCurve([[0, 0], [40, 40], [80, 80]], { session: 'January' }),
      ...makeCurve([[0, 20], [40, 60], [80, 100]], { session: 'April' }),
    ];
    const results = predictCompare(observations, {
      direction: 'marks_to_percentile',
      scoreType: 'total',
      value: 40,
    });

    expect(results.map((result) => result.session)).toEqual(['January', 'April']);
    expect(results.map((result) => result.medianPercentile)).toEqual([40, 60]);
    expect(results[0].chartPoints).toHaveLength(3);
    expect(results[1].chartPoints).toHaveLength(3);
  });

  it('uses scoring validation for invalid inputs and no_data for an empty dataset', () => {
    const observations = makeCurve([[0, 0], [40, 40]]);
    const invalidMarks = predictObservations(observations, {
      session: 'January',
      direction: 'marks_to_percentile',
      scoreType: 'total',
      value: -1,
    });
    const invalidPercentile = predictObservations(observations, {
      session: 'January',
      direction: 'percentile_to_marks',
      scoreType: 'total',
      value: 101,
    });
    const empty = predictObservations([], {
      session: 'April',
      direction: 'marks_to_percentile',
      scoreType: 'total',
      value: 40,
    });

    expect(invalidMarks.status).toBe('invalid');
    expect(invalidMarks.inputValid).toBe(false);
    expect(invalidPercentile.status).toBe('invalid');
    expect(invalidPercentile.inputValid).toBe(false);
    expect(empty.status).toBe('no_data');
    expect(empty.inputValid).toBe(true);
  });
});

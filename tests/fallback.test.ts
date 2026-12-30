import { describe, expect, it } from 'vitest';
import {
  predictCompareWithNumericFallback,
  predictObservationsWithNumericFallback,
} from '../lib/engine';
import type { Observation, ScoreType, Session } from '../lib/types';

function observation({
  marks,
  percentile,
  session = 'January',
  shift = 'Shift 1',
  scoreType = 'total',
}: {
  marks: number;
  percentile: number;
  session?: Session;
  shift?: string;
  scoreType?: ScoreType;
}): Observation {
  return {
    year: 2024,
    session,
    examDate: `${session === 'January' ? '2024-01-15' : '2024-04-15'}`,
    shift,
    scoreType,
    rawMarks: marks,
    percentile,
    source: 'Fallback test',
    sourceQuality: 'unofficial',
    scoringSchemeId: scoreType === 'total' ? 'jee_main_paper1_total_v1' : 'jee_main_paper1_subject_v1',
    observationKind: 'unofficial_estimate',
  };
}

function curve(
  points: Array<[number, number]>,
  options: { session?: Session; shift?: string; scoreType?: ScoreType } = {},
): Observation[] {
  return points.map(([marks, percentile]) => observation({ marks, percentile, ...options }));
}

describe('numeric prediction fallbacks', () => {
  const observations = [
    ...curve([[100, 50], [200, 90]], { shift: 'January 1' }),
    ...curve([[120, 60], [220, 95]], { shift: 'January 2' }),
    ...curve([[100, 55], [200, 92]], { session: 'April', shift: 'April 1' }),
  ];

  it('returns numeric fallbacks in both directions', () => {
    const forward = predictObservationsWithNumericFallback(observations, {
      session: 'January',
      direction: 'marks_to_percentile',
      scoreType: 'total',
      value: 50,
    });
    expect(forward.status).toBe('ok');
    expect(forward.fallback).toBe('nearest_observed');
    expect(forward.medianPercentile).toBe(55);
    expect(forward.supportingShifts).toBe(3);
    expect(forward.percentileRange).toBeDefined();

    const inverse = predictObservationsWithNumericFallback(observations, {
      session: 'January',
      direction: 'percentile_to_marks',
      scoreType: 'total',
      value: 99,
      currentMockMarks: 200,
    });
    expect(inverse.status).toBe('ok');
    expect(inverse.fallback).toBe('monotonic_curve');
    expect(inverse.typicalMarks).toBeGreaterThan(200);
    expect(inverse.conservativeMarks).toBeDefined();
    expect(inverse.typicalGap).toBeGreaterThan(0);
    expect(inverse.fallbackNote).toContain('rough planning estimates');
  });

  it('keeps high-percentile inverse estimates monotonic', () => {
    const highPercentileObservations = [
      ...curve([[100, 50], [200, 99.5]], { shift: 'January A' }),
      ...curve([[100, 50], [290, 100]], { shift: 'January B' }),
    ];
    const at999 = predictObservationsWithNumericFallback(highPercentileObservations, {
      session: 'January',
      direction: 'percentile_to_marks',
      scoreType: 'total',
      value: 99.9,
    });
    const at9999 = predictObservationsWithNumericFallback(highPercentileObservations, {
      session: 'January',
      direction: 'percentile_to_marks',
      scoreType: 'total',
      value: 99.99,
    });

    expect(at999.status).toBe('ok');
    expect(at9999.status).toBe('ok');
    expect(at999.fallback).toBe('monotonic_curve');
    expect(at9999.fallback).toBe('monotonic_curve');
    expect(at999.typicalMarks).toBeGreaterThan(200);
    expect(at9999.typicalMarks).toBeGreaterThan(at999.typicalMarks ?? 0);
  });

  it('uses a pooled direct estimate when the requested session has no curves', () => {
    const aprilOnly = curve([[100, 50], [140, 90]], { session: 'April' });
    const result = predictObservationsWithNumericFallback(aprilOnly, {
      session: 'January',
      direction: 'marks_to_percentile',
      scoreType: 'total',
      value: 120,
    });
    expect(result.status).toBe('ok');
    expect(result.fallback).toBe('pooled');
    expect(result.model).toBe('pooled');
    expect(result.medianPercentile).toBe(70);

    const comparison = predictCompareWithNumericFallback(aprilOnly, {
      direction: 'marks_to_percentile',
      scoreType: 'total',
      value: 120,
    });
    expect(comparison).toHaveLength(2);
    expect(comparison[0].fallback).toBe('pooled');
    expect(comparison[1].fallback).toBeUndefined();
  });

  it('does not invent numbers for invalid inputs or empty datasets', () => {
    const invalid = predictObservationsWithNumericFallback(observations, {
      session: 'January',
      direction: 'marks_to_percentile',
      scoreType: 'total',
      value: -1,
    });
    expect(invalid.status).toBe('invalid');
    expect(invalid.fallback).toBeUndefined();

    const empty = predictObservationsWithNumericFallback([], {
      session: 'January',
      direction: 'percentile_to_marks',
      scoreType: 'total',
      value: 99,
    });
    expect(empty.status).toBe('no_data');
    expect(empty.typicalMarks).toBeUndefined();
    expect(empty.fallback).toBeUndefined();
  });
});

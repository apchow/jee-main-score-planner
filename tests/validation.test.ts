import { describe, expect, it } from 'vitest';
import { backtestObservations, selectPredictionModel } from '../lib/engine';
import { runForwardChainingValidation, validateObservations } from '../lib/validation';
import type { AccuracyMetric, Direction, Observation, ScoreType, Session } from '../lib/types';

const TOTAL_SCHEME = 'jee_main_paper1_total_v1';

interface ObservationOptions {
  year: number;
  session: Session;
  shift: string;
  scoreType?: ScoreType;
  marks: number;
  percentile: number;
}

function makeObservation({
  year,
  session,
  shift,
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
    source: 'Synthetic validation test',
    sourceQuality: 'unofficial',
    scoringSchemeId: TOTAL_SCHEME,
    observationKind: 'unofficial_estimate',
  };
}

function makeCurve(
  points: Array<[number, number]>,
  options: Omit<ObservationOptions, 'marks' | 'percentile'>,
): Observation[] {
  return points.map(([marks, percentile]) => makeObservation({ ...options, marks, percentile }));
}

function makeForwardChainingData(): Observation[] {
  const observations: Observation[] = [];
  for (const year of [2022, 2023, 2024]) {
    for (const session of ['January', 'April'] as const) {
      for (const shift of ['Shift 1', 'Shift 2']) {
        const points: Array<[number, number]> = session === 'January'
          ? [[0, 0], [40, 40], [80, 80], [120, 100]]
          : [[0, 10], [40, 50], [80, 90], [120, 100]];
        observations.push(...makeCurve(points, { year, session, shift }));
      }
    }
  }
  return observations;
}

function findMetric(
  metrics: AccuracyMetric[],
  direction: Direction,
  model: 'separate' | 'pooled',
  session: Session | 'all',
): AccuracyMetric {
  const metric = metrics.find((item) => item.direction === direction
    && item.model === model
    && item.session === session);
  if (!metric) throw new Error(`Missing metric: ${direction}/${model}/${session}`);
  return metric;
}

describe('forward-chaining validation', () => {
  it('holds out later years and evaluates identical cases for separate and pooled models', () => {
    const metrics = backtestObservations(makeForwardChainingData());
    expect(metrics).toHaveLength(6);

    for (const direction of ['marks_to_percentile', 'percentile_to_marks'] as const) {
      const january = findMetric(metrics, direction, 'separate', 'January');
      const april = findMetric(metrics, direction, 'separate', 'April');
      const pooled = findMetric(metrics, direction, 'pooled', 'all');

      // Two held-out years × two shifts × four observations per session.
      expect(january.sampleSize).toBe(16);
      expect(april.sampleSize).toBe(16);
      expect(pooled.sampleSize).toBe(32);
      expect(january.validated).toBe(true);
      expect(april.validated).toBe(true);
      expect(pooled.validated).toBe(true);
      expect(january.predictionCoverage).toBe(1);
      expect(april.predictionCoverage).toBe(1);
      expect(january.meanAbsoluteError).toBe(0);
      expect(april.meanAbsoluteError).toBe(0);

      // The pooled curve is intentionally different from either session curve.
      expect(pooled.meanAbsoluteError).toBeDefined();
      if (direction === 'marks_to_percentile') {
        expect(pooled.predictionCoverage).toBe(1);
        expect(pooled.meanAbsoluteError).toBeGreaterThan(0);
      } else {
        // Pooling aggregates real January and April shift curves; it does not
        // merge them into an artificial curve, so every held-out target can be
        // covered even though the pooled MAE is different.
        expect(pooled.predictionCoverage).toBe(1);
        expect(pooled.meanAbsoluteError).toBeDefined();
        expect(january.conservativeSampleSize).toBe(16);
        expect(january.conservativeHitRate).toBe(1);
      }

      // January has four high-percentile cases (too few for a breakout).
      // April has 90th and 100th percentile cases, giving eight; pooled has 12.
      expect(january.highPercentileSampleSize).toBe(4);
      expect(january.highPercentileMae).toBeUndefined();
      expect(april.highPercentileSampleSize).toBe(8);
      expect(april.highPercentileMae).toBeDefined();
      expect(pooled.highPercentileSampleSize).toBe(12);
      expect(pooled.highPercentileMae).toBeDefined();
    }
  });

  it('exposes the same forward-chaining result through the validation facade', () => {
    const observations = makeForwardChainingData();
    expect(validateObservations(observations)).toEqual(backtestObservations(observations));
    expect(runForwardChainingValidation(observations)).toEqual(backtestObservations(observations));
  });

  it('does not leak later exam years into earlier held-out predictions', () => {
    const baseline: Array<[number, number]> = [[0, 0], [40, 40], [80, 80], [120, 100]];
    const shifted: Array<[number, number]> = [[0, 20], [40, 60], [80, 100], [120, 100]];
    const observations = [
      ...makeCurve(baseline, { year: 2022, session: 'January', shift: 'Shift 1' }),
      ...makeCurve(baseline, { year: 2023, session: 'January', shift: 'Shift 1' }),
      ...makeCurve(shifted, { year: 2024, session: 'January', shift: 'Shift 1' }),
    ];

    const metric = findMetric(
      backtestObservations(observations),
      'marks_to_percentile',
      'separate',
      'January',
    );

    // 2023 is predicted from 2022 only (zero error). 2024 is predicted from
    // 2022+2023, contributing 20+20+20+0 absolute error across eight cases.
    expect(metric.sampleSize).toBe(8);
    expect(metric.meanAbsoluteError).toBe(7.5);
  });

  it('returns unvalidated metrics without invented MAE when there is no held-out evidence', () => {
    const emptyMetrics = backtestObservations([]);
    const oneYearMetrics = backtestObservations(
      makeForwardChainingData().filter((observation) => observation.year === 2022),
    );

    for (const metrics of [emptyMetrics, oneYearMetrics]) {
      expect(metrics).toHaveLength(6);
      for (const metric of metrics) {
        expect(metric.sampleSize).toBe(0);
        expect(metric.predictionCoverage).toBe(0);
        expect(metric.validated).toBe(false);
        expect(metric.meanAbsoluteError).toBeUndefined();
        expect(metric.highPercentileMae).toBeUndefined();
      }
    }
  });

  it('selects separate sessions only when held-out error improves', () => {
    const selection = selectPredictionModel(
      makeForwardChainingData(),
      'marks_to_percentile',
      'total',
    );
    expect(selection.model).toBe('separate');
    expect(selection.reason).toContain('Separate January/April models selected');
  });

  it('selects and labels the pooled baseline when sessions are equivalent', () => {
    const observations: Observation[] = [];
    for (const year of [2022, 2023, 2024]) {
      for (const session of ['January', 'April'] as const) {
        for (const shift of ['Shift 1', 'Shift 2']) {
          observations.push(...makeCurve(
            [[0, 0], [40, 40], [80, 80], [120, 100]],
            { year, session, shift },
          ));
        }
      }
    }
    const selection = selectPredictionModel(observations, 'marks_to_percentile', 'total');
    expect(selection.model).toBe('pooled');
    expect(selection.reason).toContain('Pooled baseline selected');
  });
});

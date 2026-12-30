import {
  isCompatibleScheme,
  maxGapForScoreType,
  schemesForScoreType,
  validateMarks,
  validatePercentile,
} from './scoring';
import {
  SESSIONS,
  type AccuracyMetric,
  type Direction,
  type Observation,
  type PredictionModel,
  type PredictionResult,
  type ScoreType,
  type Session,
  type ShiftEstimate,
} from './types';

export const UNSUPPORTED_MESSAGE = 'Not enough historical data for this input.';
export const MIN_RANGE_SHIFTS = 2;
export const HIGH_PERCENTILE_THRESHOLD = 90;
export const MIN_HIGH_PERCENTILE_SAMPLES = 5;
export const MIN_VALIDATION_SAMPLE_SIZE = 3;
export const MIN_VALIDATION_PREDICTIONS = 2;
export const MIN_VALIDATION_COVERAGE = 0.5;

const EPSILON = 1e-9;
const DIRECTIONS: Direction[] = ['marks_to_percentile', 'percentile_to_marks'];

export interface CurvePoint {
  marks: number;
  percentile: number;
}

interface Curve {
  year: number;
  session: Session;
  shift: string;
  scoreType: ScoreType;
  scoringSchemeId: string;
  points: CurvePoint[];
}

interface PredictionInput {
  session: Session;
  direction: Direction;
  scoreType: ScoreType;
  value: number;
  currentMockMarks?: number;
  datasetVersion?: string;
  isDemo?: boolean;
  model?: PredictionModel;
}

interface BacktestCase {
  observation: Observation;
  session: Session;
  separateTraining: Observation[];
  pooledTraining: Observation[];
}

function roundTo(value: number, digits = 2): number {
  const factor = 10 ** digits;
  const rounded = Math.round(value * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function median(values: readonly number[]): number | undefined {
  if (values.length === 0) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[middle];
  return (sorted[middle - 1] + sorted[middle]) / 2;
}

/** Linear quantile over equally weighted shift estimates. */
function quantile(values: readonly number[], probability: number): number | undefined {
  if (values.length === 0) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 1) return sorted[0];
  const position = (sorted.length - 1) * probability;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  const fraction = position - lower;
  return sorted[lower] + (sorted[upper] - sorted[lower]) * fraction;
}

/**
 * Pool adjacent violators algorithm for a non-decreasing isotonic fit.
 * Each observation has equal weight; the input array is not mutated.
 */
export function isotonicNonDecreasing(values: readonly number[]): number[] {
  if (values.length === 0) return [];
  const blocks: Array<{ start: number; end: number; weight: number; sum: number }> = [];

  for (let index = 0; index < values.length; index += 1) {
    blocks.push({ start: index, end: index, weight: 1, sum: values[index] });
    while (blocks.length > 1) {
      const right = blocks[blocks.length - 1];
      const left = blocks[blocks.length - 2];
      if (left.sum / left.weight <= right.sum / right.weight + EPSILON) break;
      blocks.splice(blocks.length - 2, 2, {
        start: left.start,
        end: right.end,
        weight: left.weight + right.weight,
        sum: left.sum + right.sum,
      });
    }
  }

  const fitted = new Array<number>(values.length);
  for (const block of blocks) {
    const average = block.sum / block.weight;
    for (let index = block.start; index <= block.end; index += 1) {
      fitted[index] = average;
    }
  }
  return fitted;
}

function isValidObservation(observation: Observation): boolean {
  if (!Number.isInteger(observation.year)) return false;
  if (observation.session !== 'January' && observation.session !== 'April') return false;
  if (typeof observation.shift !== 'string' || observation.shift.length === 0) return false;
  if (!Number.isFinite(observation.rawMarks) || !Number.isFinite(observation.percentile)) return false;
  if (!isCompatibleScheme(observation.scoreType, observation.scoringSchemeId)) return false;
  return validateMarks(observation.scoreType, observation.rawMarks) === null
    && validatePercentile(observation.percentile) === null;
}

function makeCurvePoints(observations: Observation[]): CurvePoint[] {
  const sorted = [...observations].sort(
    (a, b) => a.rawMarks - b.rawMarks || a.percentile - b.percentile,
  );
  const fitted = isotonicNonDecreasing(sorted.map((observation) => observation.percentile));
  const groups: Array<{ marks: number; sum: number; count: number }> = [];

  for (let index = 0; index < sorted.length; index += 1) {
    const observation = sorted[index];
    const previous = groups[groups.length - 1];
    if (previous && Math.abs(previous.marks - observation.rawMarks) <= EPSILON) {
      previous.sum += fitted[index];
      previous.count += 1;
    } else {
      groups.push({ marks: observation.rawMarks, sum: fitted[index], count: 1 });
    }
  }

  const points = groups.map((group) => ({
    marks: group.marks,
    percentile: group.sum / group.count,
  }));
  for (let index = 1; index < points.length; index += 1) {
    points[index].percentile = Math.max(points[index - 1].percentile, points[index].percentile);
  }
  return points;
}

function buildCurves(
  observations: Observation[],
  scoreType: ScoreType,
  session: Session | undefined,
  poolSessions: boolean,
): Curve[] {
  const groups = new Map<string, Observation[]>();

  for (const observation of observations) {
    if (!isValidObservation(observation) || observation.scoreType !== scoreType) continue;
    if (!poolSessions && session !== undefined && observation.session !== session) continue;
    // Even a pooled baseline must not merge January and April observations
    // into one artificial shift curve. Pooling happens only when shift
    // estimates are aggregated, after each real session/shift curve is built.
    const key = [
      observation.year,
      observation.session,
      observation.shift,
      observation.scoreType,
      observation.scoringSchemeId,
    ].join('|');
    const group = groups.get(key);
    if (group) group.push(observation);
    else groups.set(key, [observation]);
  }

  return [...groups.values()]
    .map((group): Curve => {
      const first = group[0];
      return {
        year: first.year,
        session: first.session,
        shift: first.shift,
        scoreType: first.scoreType,
        scoringSchemeId: first.scoringSchemeId,
        points: makeCurvePoints(group),
      };
    })
    .sort((a, b) => a.year - b.year
      || a.session.localeCompare(b.session)
      || a.shift.localeCompare(b.shift)
      || a.scoringSchemeId.localeCompare(b.scoringSchemeId));
}

function chartPointsFor(
  observations: Observation[],
  session: Session,
  scoreType: ScoreType,
  poolSessions = false,
): Array<{ marks: number; percentile: number }> {
  const byMarks = new Map<number, number[]>();
  for (const observation of observations) {
    if (!isValidObservation(observation)
      || (!poolSessions && observation.session !== session)
      || observation.scoreType !== scoreType) continue;
    const values = byMarks.get(observation.rawMarks) ?? [];
    values.push(observation.percentile);
    byMarks.set(observation.rawMarks, values);
  }
  return [...byMarks.entries()]
    .sort(([left], [right]) => left - right)
    .map(([marks, percentiles]) => ({
      marks: roundTo(marks),
      percentile: roundTo(median(percentiles) ?? 0),
    }));
}

function interpolateCurve(
  points: readonly CurvePoint[],
  marks: number,
  scoreType: ScoreType,
): number | undefined {
  if (points.length === 0 || !Number.isFinite(marks)) return undefined;
  const first = points[0];
  const last = points[points.length - 1];
  if (marks < first.marks - EPSILON || marks > last.marks + EPSILON) return undefined;

  for (const point of points) {
    if (Math.abs(point.marks - marks) <= EPSILON) return point.percentile;
  }

  const maxGap = maxGapForScoreType(scoreType);
  for (let index = 0; index < points.length - 1; index += 1) {
    const left = points[index];
    const right = points[index + 1];
    if (marks <= left.marks || marks >= right.marks) continue;
    if (right.marks - left.marks > maxGap + EPSILON) return undefined;
    const fraction = (marks - left.marks) / (right.marks - left.marks);
    return left.percentile + (right.percentile - left.percentile) * fraction;
  }
  return undefined;
}

/**
 * Find the first whole mark whose interpolated percentile reaches target.
 * A large gap is never crossed to infer a mark; exact lower endpoints remain
 * usable because they are observed points rather than extrapolations.
 */
function lowestMarkReachingPercentile(
  points: readonly CurvePoint[],
  target: number,
  scoreType: ScoreType,
): number | undefined {
  if (points.length === 0 || !Number.isFinite(target)) return undefined;
  const first = points[0];
  const last = points[points.length - 1];
  if (target < first.percentile - EPSILON || target > last.percentile + EPSILON) return undefined;

  // A cutoff-only shift supports its observed target only. It must not
  // invent a curve or extrapolate to any other percentile.
  if (points.length === 1) {
    return Math.abs(target - first.percentile) <= EPSILON ? first.marks : undefined;
  }

  const maxGap = maxGapForScoreType(scoreType);
  for (let index = 0; index < points.length - 1; index += 1) {
    const left = points[index];
    const right = points[index + 1];
    const gap = right.marks - left.marks;

    if (target <= left.percentile + EPSILON) {
      // All observation marks are whole numbers under the supplied schemes.
      return left.marks;
    }

    if (target > right.percentile + EPSILON) {
      // Every mark in this segment is below the target, so a large gap can
      // be skipped without interpolating across it.
      continue;
    }

    // An observed endpoint is valid even when the adjacent gap is large.
    if (Math.abs(target - right.percentile) <= EPSILON) return right.marks;

    // The target is crossed inside this segment. Never infer a crossing in a
    // gap that is too large, even when the right endpoint reaches the target.
    if (gap > maxGap + EPSILON) return undefined;
    const denominator = right.percentile - left.percentile;
    const fraction = denominator === 0
      ? 0
      : Math.max(0, Math.min(1, (target - left.percentile) / denominator));
    const crossing = left.marks + (right.marks - left.marks) * fraction;
    const candidate = Math.max(left.marks, Math.ceil(crossing - 1e-7));
    if (candidate > right.marks) return undefined;
    const achieved = interpolateCurve(points, candidate, scoreType);
    if (achieved !== undefined && achieved + EPSILON >= target) return candidate;
  }
  return undefined;
}

function baseResult(
  observations: Observation[],
  input: PredictionInput,
  curves: Curve[],
): PredictionResult {
  const pooled = input.model === 'pooled';
  const shifts: ShiftEstimate[] = curves.map((curve) => ({
    shiftId: curve.shift,
    year: curve.year,
    session: curve.session,
    supported: false,
    reason: 'Not evaluated.',
  }));
  return {
    session: input.session,
    scoreType: input.scoreType,
    direction: input.direction,
    model: pooled ? 'pooled' : 'separate',
    status: 'unsupported',
    inputValid: true,
    supportingShifts: 0,
    eligibleShifts: curves.length,
    shifts,
    chartPoints: chartPointsFor(observations, input.session, input.scoreType, pooled),
    currentMockMarks: input.currentMockMarks,
    datasetVersion: input.datasetVersion ?? 'unknown',
    isDemo: input.isDemo ?? false,
  };
}

function invalidResult(
  observations: Observation[],
  input: PredictionInput,
  curves: Curve[],
  message: string,
): PredictionResult {
  const result = baseResult(observations, input, curves);
  result.status = 'invalid';
  result.inputValid = false;
  result.message = message;
  result.shifts = result.shifts.map((shift) => ({ ...shift, reason: 'Invalid input.' }));
  return result;
}

function predictInternal(
  observations: Observation[],
  input: PredictionInput,
  poolSessions: boolean,
): PredictionResult {
  input = { ...input, model: poolSessions ? 'pooled' : 'separate' };
  const curves = buildCurves(observations, input.scoreType, input.session, poolSessions);
  const result = baseResult(observations, input, curves);

  if (input.direction !== 'marks_to_percentile' && input.direction !== 'percentile_to_marks') {
    return invalidResult(observations, input, curves, 'Invalid prediction direction.');
  }

  const validationMessage = input.direction === 'marks_to_percentile'
    ? validateMarks(input.scoreType, input.value)
    : validatePercentile(input.value);
  if (validationMessage !== null) {
    return invalidResult(observations, input, curves, validationMessage);
  }
  if (input.currentMockMarks !== undefined) {
    const mockMessage = validateMarks(input.scoreType, input.currentMockMarks);
    if (mockMessage !== null) return invalidResult(observations, input, curves, mockMessage);
  }

  if (curves.length === 0) {
    if (observations.length === 0) {
      result.status = 'no_data';
      result.message = 'No historical observations for this session and score type.';
    } else {
      result.status = 'unsupported';
      result.message = UNSUPPORTED_MESSAGE;
    }
    return result;
  }

  const estimates: number[] = [];
  for (const [curveIndex, curve] of curves.entries()) {
    let estimate: number | undefined;
    let reason: string | undefined;
    if (curve.points.length === 0) {
      reason = 'Insufficient observations to form a curve.';
    } else if (input.direction === 'marks_to_percentile') {
      estimate = interpolateCurve(curve.points, input.value, input.scoreType);
      if (estimate === undefined) {
        reason = 'Marks are outside the observed range or cross an unsupported gap.';
      }
    } else {
      estimate = lowestMarkReachingPercentile(curve.points, input.value, input.scoreType);
      if (estimate === undefined) {
        reason = 'Percentile is outside the observed range or crosses an unsupported gap.';
      }
    }

    const shift = result.shifts[curveIndex];
    if (estimate === undefined) {
      if (shift) shift.reason = reason ?? UNSUPPORTED_MESSAGE;
    } else {
      estimates.push(estimate);
      if (shift) {
        shift.supported = true;
        shift.reason = undefined;
        if (input.direction === 'marks_to_percentile') {
          shift.marks = roundTo(input.value);
          shift.percentile = roundTo(estimate);
        } else {
          shift.marks = estimate;
          shift.percentile = roundTo(input.value);
        }
      }
    }
  }

  result.supportingShifts = estimates.length;
  if (estimates.length === 0) {
    result.status = 'unsupported';
    result.message = UNSUPPORTED_MESSAGE;
    return result;
  }

  const typical = median(estimates);
  if (typical === undefined) {
    result.status = 'unsupported';
    result.message = UNSUPPORTED_MESSAGE;
    return result;
  }

  result.status = 'ok';
  if (input.direction === 'marks_to_percentile') {
    result.medianPercentile = roundTo(typical);
    result.selectedMark = roundTo(input.value);
    result.selectedPercentile = result.medianPercentile;
    if (estimates.length >= MIN_RANGE_SHIFTS) {
      const low = quantile(estimates, 0.1);
      const high = quantile(estimates, 0.9);
      if (low !== undefined && high !== undefined) {
        result.percentileRange = { low: roundTo(low), high: roundTo(high) };
      }
    }
    return result;
  }

  result.typicalMarks = Math.round(typical);
  result.selectedMark = result.typicalMarks;
  result.selectedPercentile = roundTo(input.value);
  const hasConservativeCoverage = estimates.length >= MIN_RANGE_SHIFTS
    && estimates.length === curves.length;
  if (hasConservativeCoverage) {
    const conservative = quantile(estimates, 0.9);
    if (conservative !== undefined) {
      result.conservativeMarks = Math.ceil(conservative - 1e-7);
    }
  }
  if (input.currentMockMarks !== undefined) {
    result.typicalGap = roundTo(result.typicalMarks - input.currentMockMarks);
    if (result.conservativeMarks !== undefined) {
      result.conservativeGap = roundTo(result.conservativeMarks - input.currentMockMarks);
    }
  }
  return result;
}

export function predictObservations(observations: Observation[], input: {
  session: Session;
  direction: Direction;
  scoreType: ScoreType;
  value: number;
  currentMockMarks?: number;
  datasetVersion?: string;
  isDemo?: boolean;
  model?: PredictionModel;
}): PredictionResult {
  return predictInternal(observations, input, input.model === 'pooled');
}

export function predictCompare(observations: Observation[], input: {
  direction: Direction;
  scoreType: ScoreType;
  value: number;
  currentMockMarks?: number;
  datasetVersion?: string;
  isDemo?: boolean;
  model?: PredictionModel;
}): PredictionResult[] {
  return SESSIONS.map((session) => predictObservations(observations, { ...input, session }));
}

const POOLED_FALLBACK_NOTE = 'Pooled January/April fallback used because the selected session model could not support this input.';
const NEAREST_FALLBACK_NOTE = 'Nearest-observed fallback across available shifts. The input was outside supported curve coverage, so treat these numbers as rough planning estimates, not shift-specific historical predictions.';
const MONOTONIC_FALLBACK_NOTE = 'Monotonic curve fallback: interpolated between median observed marks at adjacent percentile anchors; values outside the anchors are extrapolated and capped to the valid mark range. Treat these numbers as rough planning estimates, not an official NTA prediction.';

interface PercentileAnchor {
  percentile: number;
  typical: number;
  conservative: number;
}

/** Build a pooled, monotone percentile-to-marks curve from observed anchors. */
function monotonicPercentileAnchors(
  observations: Observation[],
  scoreType: ScoreType,
): PercentileAnchor[] {
  const marksByPercentile = new Map<number, number[]>();
  for (const observation of observations) {
    if (!isValidObservation(observation) || observation.scoreType !== scoreType) continue;
    const percentile = roundTo(observation.percentile, 2);
    const marks = marksByPercentile.get(percentile) ?? [];
    marks.push(observation.rawMarks);
    marksByPercentile.set(percentile, marks);
  }

  const anchors = [...marksByPercentile.entries()]
    .map(([percentile, marks]) => ({
      percentile,
      typical: median(marks) ?? 0,
      conservative: quantile(marks, 0.9) ?? median(marks) ?? 0,
    }))
    .sort((a, b) => a.percentile - b.percentile);
  if (anchors.length < 2) return anchors;

  // Different shifts can disagree at a shared percentile. Isotonic fitting
  // prevents a higher percentile from requiring fewer marks.
  const typical = isotonicNonDecreasing(anchors.map((anchor) => anchor.typical));
  const conservative = isotonicNonDecreasing(anchors.map((anchor) => anchor.conservative));
  return anchors.map((anchor, index) => ({
    ...anchor,
    typical: typical[index],
    conservative: Math.max(typical[index], conservative[index]),
  }));
}

function interpolatePercentileAnchor(
  anchors: readonly PercentileAnchor[],
  target: number,
  scoreType: ScoreType,
  key: 'typical' | 'conservative',
): number | undefined {
  if (anchors.length === 0) return undefined;
  const scheme = schemesForScoreType(scoreType)[0];
  const clamp = (value: number) => Math.min(scheme.maxMarks, Math.max(scheme.minMarks, value));
  if (anchors.length === 1) {
    return Math.abs(target - anchors[0].percentile) <= EPSILON
      ? clamp(anchors[0][key])
      : undefined;
  }

  let left: PercentileAnchor | undefined;
  let right: PercentileAnchor | undefined;
  if (target <= anchors[0].percentile) {
    left = anchors[0];
    right = anchors[1];
  } else if (target >= anchors[anchors.length - 1].percentile) {
    left = anchors[anchors.length - 2];
    right = anchors[anchors.length - 1];
  } else {
    for (let index = 0; index < anchors.length - 1; index += 1) {
      if (target >= anchors[index].percentile && target <= anchors[index + 1].percentile) {
        left = anchors[index];
        right = anchors[index + 1];
        break;
      }
    }
  }
  if (!left || !right) return undefined;

  const span = right.percentile - left.percentile;
  if (span <= EPSILON) return clamp(right[key]);
  const fraction = (target - left.percentile) / span;
  return clamp(left[key] + (right[key] - left[key]) * fraction);
}

/**
 * Replace nearest-point copying with a monotone curve for inverse predictions.
 * This is still an estimate: the source observations are unofficial and sparse.
 */
function monotonicPercentileResult(
  observations: Observation[],
  input: PredictionInput,
  original: PredictionResult,
): PredictionResult {
  const curves = buildCurves(observations, input.scoreType, undefined, true);
  const anchors = monotonicPercentileAnchors(observations, input.scoreType);
  if (curves.length === 0 || anchors.length < 2) return original;

  const typical = interpolatePercentileAnchor(anchors, input.value, input.scoreType, 'typical');
  if (typical === undefined) return original;
  const conservative = interpolatePercentileAnchor(
    anchors,
    input.value,
    input.scoreType,
    'conservative',
  );
  const scheme = schemesForScoreType(input.scoreType)[0];
  const typicalMarks = Math.round(typical);
  const conservativeMarks = Math.min(
    scheme.maxMarks,
    Math.max(typicalMarks, Math.ceil((conservative ?? typical) - 1e-7)),
  );

  const result = baseResult(observations, { ...input, model: 'pooled' }, curves);
  result.status = 'ok';
  result.supportingShifts = curves.length;
  result.eligibleShifts = curves.length;
  result.fallback = 'monotonic_curve';
  result.fallbackNote = MONOTONIC_FALLBACK_NOTE;
  result.modelNote = MONOTONIC_FALLBACK_NOTE;
  result.typicalMarks = typicalMarks;
  result.conservativeMarks = conservativeMarks;
  result.selectedMark = typicalMarks;
  result.selectedPercentile = roundTo(input.value);
  result.shifts = result.shifts.map((shift) => ({
    ...shift,
    supported: true,
    reason: 'Contributes to the aggregate monotonic percentile anchors; not an individual shift prediction.',
  }));
  if (input.currentMockMarks !== undefined) {
    result.typicalGap = roundTo(result.typicalMarks - input.currentMockMarks);
    result.conservativeGap = roundTo(result.conservativeMarks - input.currentMockMarks);
  }
  return result;
}

function nearestObservedResult(
  observations: Observation[],
  input: PredictionInput,
  original: PredictionResult,
): PredictionResult {
  // Pooling is used only for the fallback; real shift curves are still built
  // separately and each shift receives equal weight in the aggregate.
  const curves = buildCurves(observations, input.scoreType, undefined, true);
  if (curves.length === 0) return original;

  const result = baseResult(observations, { ...input, model: 'pooled' }, curves);
  const estimates: number[] = [];
  for (const [curveIndex, curve] of curves.entries()) {
    let nearest: CurvePoint | undefined;
    let nearestDistance = Number.POSITIVE_INFINITY;
    for (const point of curve.points) {
      const distance = input.direction === 'marks_to_percentile'
        ? Math.abs(point.marks - input.value)
        : Math.abs(point.percentile - input.value);
      if (distance < nearestDistance) {
        nearest = point;
        nearestDistance = distance;
      }
    }
    if (!nearest) continue;

    const estimate = input.direction === 'marks_to_percentile' ? nearest.percentile : nearest.marks;
    estimates.push(estimate);
    const shift = result.shifts[curveIndex];
    if (shift) {
      shift.supported = true;
      shift.reason = 'Nearest observed point used because this input was outside the curve’s supported range or gap.';
      if (input.direction === 'marks_to_percentile') {
        shift.marks = roundTo(input.value);
        shift.percentile = roundTo(nearest.percentile);
      } else {
        shift.marks = nearest.marks;
        shift.percentile = roundTo(input.value);
      }
    }
  }

  const typical = median(estimates);
  if (typical === undefined) return original;
  result.status = 'ok';
  result.supportingShifts = estimates.length;
  result.fallback = 'nearest_observed';
  result.fallbackNote = NEAREST_FALLBACK_NOTE;
  result.modelNote = NEAREST_FALLBACK_NOTE;

  if (input.direction === 'marks_to_percentile') {
    result.medianPercentile = roundTo(typical);
    result.selectedMark = roundTo(input.value);
    result.selectedPercentile = result.medianPercentile;
    if (estimates.length >= MIN_RANGE_SHIFTS) {
      const low = quantile(estimates, 0.1);
      const high = quantile(estimates, 0.9);
      if (low !== undefined && high !== undefined) {
        result.percentileRange = { low: roundTo(low), high: roundTo(high) };
      }
    }
    return result;
  }

  result.typicalMarks = Math.round(typical);
  result.selectedMark = result.typicalMarks;
  result.selectedPercentile = roundTo(input.value);
  if (estimates.length >= MIN_RANGE_SHIFTS && estimates.length === curves.length) {
    const conservative = quantile(estimates, 0.9);
    if (conservative !== undefined) result.conservativeMarks = Math.ceil(conservative - 1e-7);
  }
  if (input.currentMockMarks !== undefined) {
    result.typicalGap = roundTo(result.typicalMarks - input.currentMockMarks);
    if (result.conservativeMarks !== undefined) {
      result.conservativeGap = roundTo(result.conservativeMarks - input.currentMockMarks);
    }
  }
  return result;
}

/**
 * Public-prediction wrapper. Direct model results and backtests remain
 * unchanged; unsupported valid inputs receive explicitly labeled fallbacks.
 */
export function predictObservationsWithNumericFallback(
  observations: Observation[],
  input: PredictionInput,
): PredictionResult {
  const direct = predictObservations(observations, input);
  if (direct.status === 'ok' || direct.status === 'invalid') return direct;

  if (input.model !== 'pooled') {
    const pooled = predictObservations(observations, { ...input, model: 'pooled' });
    if (pooled.status === 'ok') {
      return {
        ...pooled,
        fallback: 'pooled',
        fallbackNote: POOLED_FALLBACK_NOTE,
        modelNote: POOLED_FALLBACK_NOTE,
      };
    }
  }

  if (input.direction === 'percentile_to_marks') {
    return monotonicPercentileResult(observations, input, direct);
  }
  return nearestObservedResult(observations, input, direct);
}

export function predictCompareWithNumericFallback(
  observations: Observation[],
  input: Omit<PredictionInput, 'session'>,
): PredictionResult[] {
  return SESSIONS.map((session) => predictObservationsWithNumericFallback(observations, { ...input, session }));
}

function validationSource(observations: Observation[]): Observation[] {
  const valid = observations.filter(isValidObservation);
  const total = valid.filter((observation) => observation.scoreType === 'total');
  if (total.length > 0) return total;
  const scoreTypes = new Set(valid.map((observation) => observation.scoreType));
  // AccuracyMetric has no scoreType field. Do not mix incompatible mark scales.
  return scoreTypes.size === 1 ? valid : [];
}

function evaluateMetric(
  cases: BacktestCase[],
  direction: Direction,
  model: PredictionModel,
  session: Session | 'all',
  scoreType?: ScoreType,
): AccuracyMetric {
  const errors: number[] = [];
  const highErrors: number[] = [];
  let predictedCount = 0;
  let highCaseCount = 0;
  let conservativeSampleSize = 0;
  let conservativeHits = 0;

  for (const testCase of cases) {
    const observation = testCase.observation;
    if (observation.percentile >= HIGH_PERCENTILE_THRESHOLD) highCaseCount += 1;
    const training = model === 'separate' ? testCase.separateTraining : testCase.pooledTraining;
    const value = direction === 'marks_to_percentile' ? observation.rawMarks : observation.percentile;
    const prediction = predictInternal(training, {
      session: testCase.session,
      direction,
      scoreType: observation.scoreType,
      value,
      datasetVersion: 'forward-chaining-backtest',
      isDemo: false,
    }, model === 'pooled');
    const predicted = direction === 'marks_to_percentile'
      ? prediction.medianPercentile
      : prediction.typicalMarks;
    if (predicted === undefined) continue;

    predictedCount += 1;
    const actual = direction === 'marks_to_percentile' ? observation.percentile : observation.rawMarks;
    const error = Math.abs(predicted - actual);
    errors.push(error);
    if (observation.percentile >= HIGH_PERCENTILE_THRESHOLD) highErrors.push(error);

    if (direction === 'percentile_to_marks' && prediction.conservativeMarks !== undefined) {
      conservativeSampleSize += 1;
      // A conservative mark target is a hit when it covers the observed mark.
      if (observation.rawMarks <= prediction.conservativeMarks + EPSILON) conservativeHits += 1;
    }
  }

  const sampleSize = cases.length;
  const coverage = sampleSize === 0 ? 0 : predictedCount / sampleSize;
  const validated = sampleSize >= MIN_VALIDATION_SAMPLE_SIZE
    && predictedCount >= MIN_VALIDATION_PREDICTIONS
    && coverage >= MIN_VALIDATION_COVERAGE;
  const metric: AccuracyMetric = {
    direction,
    model,
    session,
    scoreType,
    sampleSize,
    predictionCoverage: roundTo(coverage, 4),
    validated,
  };

  if (validated && errors.length > 0) {
    metric.meanAbsoluteError = roundTo(errors.reduce((sum, error) => sum + error, 0) / errors.length);
  }
  if (highCaseCount > 0) metric.highPercentileSampleSize = highCaseCount;
  if (validated && highErrors.length >= MIN_HIGH_PERCENTILE_SAMPLES) {
    metric.highPercentileMae = roundTo(
      highErrors.reduce((sum, error) => sum + error, 0) / highErrors.length,
    );
  }
  if (direction === 'percentile_to_marks') {
    metric.conservativeSampleSize = conservativeSampleSize;
    if (conservativeSampleSize > 0) {
      metric.conservativeHitRate = roundTo(conservativeHits / conservativeSampleSize, 4);
    }
  }
  return metric;
}

/**
 * Forward-chaining backtest. The earliest year is always training-only; each
 * later year is held out in full and can only train on strictly earlier years.
 */
export function backtestObservations(observations: Observation[], scoreType?: ScoreType): AccuracyMetric[] {
  const source = scoreType
    ? observations.filter((observation) => isValidObservation(observation) && observation.scoreType === scoreType)
    : validationSource(observations);
  const years = [...new Set(source.map((observation) => observation.year))]
    .sort((a, b) => a - b);
  const cases: BacktestCase[] = [];

  for (const year of years.slice(1)) {
    const earlier = source.filter((observation) => observation.year < year);
    for (const session of SESSIONS) {
      const separateTraining = earlier.filter((observation) => observation.session === session);
      const heldOut = source.filter(
        (observation) => observation.year === year && observation.session === session,
      );
      for (const observation of heldOut) {
        cases.push({
          observation,
          session,
          separateTraining,
          pooledTraining: earlier,
        });
      }
    }
  }

  const metrics: AccuracyMetric[] = [];
  for (const direction of DIRECTIONS) {
    for (const session of SESSIONS) {
      metrics.push(evaluateMetric(
        cases.filter((testCase) => testCase.session === session),
        direction,
        'separate',
        session,
        scoreType,
      ));
    }
    metrics.push(evaluateMetric(cases, direction, 'pooled', 'all', scoreType));
  }
  return metrics;
}

export interface ModelSelection {
  model: PredictionModel;
  reason: string;
  metrics: AccuracyMetric[];
}

function weightedMae(metrics: AccuracyMetric[]): number | undefined {
  const usable = metrics.filter((metric) => metric.validated
    && metric.meanAbsoluteError !== undefined
    && metric.sampleSize > 0
    && metric.predictionCoverage > 0);
  const totalWeight = usable.reduce((sum, metric) => sum + metric.sampleSize * metric.predictionCoverage, 0);
  if (totalWeight === 0) return undefined;
  const weighted = usable.reduce(
    (sum, metric) => sum + (metric.meanAbsoluteError ?? 0) * metric.sampleSize * metric.predictionCoverage,
    0,
  );
  return weighted / totalWeight;
}

/**
 * Choose the prediction baseline using only forward-chaining evidence. The
 * separate-session MAE is weighted over the same held-out cases as the pooled
 * metric; equal or worse separate performance selects the pooled baseline.
 */
export function selectPredictionModel(
  observations: Observation[],
  direction: Direction,
  scoreType: ScoreType,
): ModelSelection {
  const metrics = backtestObservations(observations, scoreType)
    .filter((metric) => metric.direction === direction);
  const separateMetrics = metrics.filter((metric) => metric.model === 'separate');
  const pooledMetric = metrics.find((metric) => metric.model === 'pooled');
  const separateMae = weightedMae(separateMetrics);
  const pooledMae = pooledMetric?.validated ? pooledMetric.meanAbsoluteError : undefined;
  const separateValidated = separateMae !== undefined;
  const pooledValidated = pooledMae !== undefined;

  let model: PredictionModel = 'separate';
  let reason = 'Separate session model retained; held-out evidence is insufficient to validate a January–April difference.';

  if (separateValidated && pooledValidated && separateMae !== undefined && pooledMae !== undefined) {
    if (separateMae < pooledMae - 1e-9) {
      model = 'separate';
      reason = `Separate January/April models selected: held-out MAE ${separateMae.toFixed(2)} versus pooled ${pooledMae.toFixed(2)}.`;
    } else {
      model = 'pooled';
      reason = `Pooled baseline selected: separate session MAE ${separateMae.toFixed(2)} did not improve on pooled MAE ${pooledMae.toFixed(2)}.`;
    }
  } else if (pooledValidated && !separateValidated) {
    model = 'pooled';
    reason = 'Pooled baseline selected because it has better-supported held-out coverage; separate session validation is insufficient.';
  } else if (separateValidated && !pooledValidated) {
    reason = 'Separate session model retained because pooled validation is insufficient.';
  }

  return { model, reason, metrics };
}

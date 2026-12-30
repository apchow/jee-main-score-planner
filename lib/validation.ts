import { backtestObservations } from './engine';
import type { AccuracyMetric, Observation } from './types';

export { backtestObservations, selectPredictionModel } from './engine';
export type { ModelSelection } from './engine';

export const VALIDATION_NOTE = 'Forward chaining holds out complete later exam years; separate and pooled models use identical held-out cases.';

/** Public validation facade for the pure forward-chaining backtest. */
export function validateObservations(observations: Observation[]): AccuracyMetric[] {
  return backtestObservations(observations);
}

/** Explicitly named alias for callers that want to emphasize the split. */
export function runForwardChainingValidation(observations: Observation[]): AccuracyMetric[] {
  return backtestObservations(observations);
}

'use client';

import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import CampusHero from '@/components/CampusHero';
import {
  SCORE_TYPES,
  type DatasetResponse,
  type Direction,
  type PredictRequest,
  type PredictResponse,
  type PredictionResult,
  type ScoreType,
  type SessionSelection,
} from '@/lib/types';
import {
  SCORE_TYPE_LABELS,
  schemesForScoreType,
  validateMarks,
  validatePercentile,
} from '@/lib/scoring';

const UNSUPPORTED_MESSAGE = 'Not enough historical data for this input.';
const ESTIMATE_DISCLAIMER = 'Historical estimate, not an official NTA prediction.';

const sessionOptions: Array<{ value: SessionSelection; label: string }> = [
  { value: 'January', label: 'January' },
  { value: 'April', label: 'April' },
  { value: 'compare', label: 'Compare both' },
];

const directionOptions: Array<{ value: Direction; label: string }> = [
  { value: 'marks_to_percentile', label: 'Marks → Percentile' },
  { value: 'percentile_to_marks', label: 'Percentile → Marks' },
];

type FieldErrors = {
  value?: string;
  currentMockMarks?: string;
  form?: string;
};

function formatNumber(value: number | undefined, maximumFractionDigits = 2): string {
  if (value === undefined || !Number.isFinite(value)) return 'Not available';
  return value.toLocaleString('en-US', { maximumFractionDigits });
}

function formatChartNumber(value: number): string {
  return value.toLocaleString('en-US', { maximumFractionDigits: 1 });
}

function formatGap(value: number | undefined, direction: Direction): string {
  if (value === undefined || !Number.isFinite(value)) return 'Not available';
  const unit = direction === 'percentile_to_marks' ? ' marks' : '';
  if (value === 0) return `0${unit} (unchanged)`;
  const sign = value > 0 ? '+' : '';
  return `${sign}${formatNumber(value)}${unit}`;
}

function datasetVersion(dataset: DatasetResponse | null): string | undefined {
  return dataset?.selectedVersion?.version ?? dataset?.versions[0]?.version;
}

export default function Predictor() {
  const [session, setSession] = useState<SessionSelection>('January');
  const [direction, setDirection] = useState<Direction>('marks_to_percentile');
  const [scoreType, setScoreType] = useState<ScoreType>('total');
  const [value, setValue] = useState('');
  const [currentMockMarks, setCurrentMockMarks] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [dataset, setDataset] = useState<DatasetResponse | null>(null);
  const [datasetLoading, setDatasetLoading] = useState(true);
  const [datasetError, setDatasetError] = useState('');
  const [prediction, setPrediction] = useState<PredictResponse | null>(null);
  const [predictionError, setPredictionError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const loadDataset = useCallback(async () => {
    setDatasetLoading(true);
    setDatasetError('');
    try {
      const response = await fetch('/api/datasets', { cache: 'no-store' });
      if (!response.ok) throw new Error(`Dataset request failed (${response.status}).`);
      const data = (await response.json()) as DatasetResponse;
      setDataset(data);
    } catch (error) {
      setDatasetError(error instanceof Error ? error.message : 'Unable to load dataset coverage.');
    } finally {
      setDatasetLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDataset();
  }, [loadDataset]);

  const coverageByType = new Map(
    (dataset?.coverage ?? []).map((coverage) => [coverage.scoreType, coverage] as const),
  );

  const coverageUnavailable = (type: ScoreType): boolean => {
    if (!dataset) return false;
    const coverage = coverageByType.get(type);
    return !coverage || !coverage.available;
  };

  const coverageReason = (type: ScoreType): string => {
    if (!dataset) return '';
    const coverage = coverageByType.get(type);
    if (!coverage) return 'No coverage information is available for this score type.';
    if (!coverage.available) return coverage.reason || 'Coverage is unavailable for this score type.';
    return '';
  };

  const selectedCoverageReason = coverageReason(scoreType);
  const selectedCoverageUnavailable = coverageUnavailable(scoreType);
  const currentVersion = datasetVersion(dataset);
  const datasetIsDemo = Boolean(dataset?.isDemo);
  const scheme = schemesForScoreType(scoreType)[0];

  function validateValue(rawValue: string): string | null {
    if (rawValue.trim() === '') {
      return direction === 'marks_to_percentile' ? 'Enter your marks.' : 'Enter your percentile.';
    }
    const parsed = Number(rawValue);
    if (!Number.isFinite(parsed)) {
      return direction === 'marks_to_percentile' ? 'Enter a valid number of marks.' : 'Enter a valid percentile.';
    }
    return direction === 'marks_to_percentile'
      ? validateMarks(scoreType, parsed)
      : validatePercentile(parsed);
  }

  function validateCurrentMock(rawValue: string): string | null {
    if (rawValue.trim() === '') return null;
    const parsed = Number(rawValue);
    if (!Number.isFinite(parsed)) return 'Enter a valid current mock score.';
    return validateMarks(scoreType, parsed);
  }

  function clearPrediction() {
    setPrediction(null);
    setPredictionError('');
  }

  function chooseSession(nextSession: SessionSelection) {
    setSession(nextSession);
    clearPrediction();
  }

  function chooseDirection(nextDirection: Direction) {
    setDirection(nextDirection);
    setValue('');
    setCurrentMockMarks('');
    setErrors({});
    clearPrediction();
  }

  function chooseScoreType(nextScoreType: ScoreType) {
    setScoreType(nextScoreType);
    setValue('');
    setCurrentMockMarks('');
    setErrors({});
    clearPrediction();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextErrors: FieldErrors = {};
    const valueError = validateValue(value);
    const mockError = direction === 'percentile_to_marks' ? validateCurrentMock(currentMockMarks) : null;
    if (valueError) nextErrors.value = valueError;
    if (mockError) nextErrors.currentMockMarks = mockError;
    if (selectedCoverageUnavailable) {
      nextErrors.form = 'This score type does not have available historical coverage.';
    }
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      clearPrediction();
      return;
    }

    const request: PredictRequest = {
      session,
      direction,
      scoreType,
      value: Number(value),
      currentMockMarks:
        direction === 'percentile_to_marks' && currentMockMarks.trim() !== ''
          ? Number(currentMockMarks)
          : undefined,
    };
    if (currentVersion) request.datasetVersion = currentVersion;

    setErrors({});
    setIsSubmitting(true);
    clearPrediction();
    try {
      const response = await fetch('/api/predict', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
      });
      const data = (await response.json().catch(() => null)) as PredictResponse | null;
      if (data && Array.isArray(data.results)) {
        setPrediction(data);
        if (!response.ok) setPredictionError('The prediction service returned an error. Review the result below.');
        return;
      }
      if (!response.ok) throw new Error(`Prediction request failed (${response.status}).`);
      if (!data) throw new Error('The prediction service returned an invalid response.');
      setPrediction(data);
    } catch (error) {
      setPredictionError(error instanceof Error ? error.message : 'Unable to calculate an estimate.');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-7xl px-5 py-10 sm:px-8 sm:py-12 lg:px-10">
      <div className="-mx-5 -mt-10 mb-8 sm:-mx-8 sm:-mt-12 lg:-mx-10">
        <CampusHero
          datasetVersion={currentVersion}
          isDemo={datasetIsDemo}
          loading={datasetLoading}
        />
      </div>

      {datasetError && (
        <div role="alert" className="mb-6 flex flex-col gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 sm:flex-row sm:items-center sm:justify-between">
          <p>{datasetError} You can retry loading coverage or submit without coverage filtering.</p>
          <button
            type="button"
            onClick={() => void loadDataset()}
            className="w-fit rounded-lg border border-red-300 bg-white px-3 py-2 font-semibold text-red-800 hover:bg-red-100"
          >
            Retry dataset coverage
          </button>
        </div>
      )}

      {datasetIsDemo && (
        <div className="mb-6 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900">
          <strong>Demo dataset responses.</strong> These results use illustrative demo data and are not official NTA predictions.
        </div>
      )}

      <section id="planner" aria-labelledby="predictor-form-heading" className="scroll-mt-24 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <div className="mb-6">
          <h2 id="predictor-form-heading" className="font-serif text-3xl tracking-tight text-[#11130f]">Build your estimate</h2>
          <p className="mt-1 text-sm text-slate-500">Choose a session and conversion direction, then enter a score.</p>
        </div>
        <form onSubmit={handleSubmit} noValidate>
          <div className="grid gap-6 lg:grid-cols-2">
            <fieldset>
              <legend className="mb-2 text-sm font-semibold text-slate-700">Exam session</legend>
              <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-100 p-1" role="group" aria-label="Exam session">
                {sessionOptions.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={session === option.value}
                    onClick={() => chooseSession(option.value)}
                    className={`rounded-lg px-2 py-2.5 text-sm font-semibold transition ${
                      session === option.value
                        ? 'bg-[#11130f] text-[#d7ff64] shadow-sm'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </fieldset>

            <fieldset>
              <legend className="mb-2 text-sm font-semibold text-slate-700">Conversion direction</legend>
              <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1" role="group" aria-label="Conversion direction">
                {directionOptions.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={direction === option.value}
                    onClick={() => chooseDirection(option.value)}
                    className={`rounded-lg px-2 py-2.5 text-sm font-semibold transition ${
                      direction === option.value
                        ? 'bg-[#11130f] text-[#d7ff64] shadow-sm'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </fieldset>
          </div>

          <div className="mt-6 grid gap-5 md:grid-cols-2">
            <div>
              <label htmlFor="score-type" className="mb-2 block text-sm font-semibold text-slate-700">Score type</label>
              <select
                id="score-type"
                name="scoreType"
                value={scoreType}
                onChange={(event) => chooseScoreType(event.target.value as ScoreType)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-3 text-sm text-slate-900 shadow-sm"
              >
                {SCORE_TYPES.map((type) => (
                  <option key={type} value={type} disabled={coverageUnavailable(type)}>
                    {SCORE_TYPE_LABELS[type]}{coverageUnavailable(type) ? ' — unavailable' : ''}
                  </option>
                ))}
              </select>
              <p className="mt-2 text-xs leading-5 text-slate-500">
                {direction === 'marks_to_percentile'
                  ? `Marks use the ${scheme.label} scoring scheme.`
                  : 'Percentile must be between 0 and 100, with up to two decimal places.'}
              </p>
            </div>

            <div>
              <label htmlFor="score-value" className="mb-2 block text-sm font-semibold text-slate-700">
                {direction === 'marks_to_percentile' ? 'Your marks' : 'Your percentile'}
              </label>
              <input
                id="score-value"
                name="value"
                type="number"
                inputMode="decimal"
                required
                min={direction === 'marks_to_percentile' ? scheme.minMarks : 0}
                max={direction === 'marks_to_percentile' ? scheme.maxMarks : 100}
                step={direction === 'marks_to_percentile' ? scheme.step : 0.01}
                value={value}
                onChange={(event) => {
                  setValue(event.target.value);
                  setErrors((current) => ({ ...current, value: undefined, form: undefined }));
                }}
                onBlur={() => {
                  const error = validateValue(value);
                  if (error) setErrors((current) => ({ ...current, value: error }));
                }}
                placeholder={direction === 'marks_to_percentile' ? 'e.g. 180' : 'e.g. 99.99'}
                aria-invalid={Boolean(errors.value)}
                aria-describedby={`score-value-help${errors.value ? ' score-value-error' : ''}`}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-3 text-sm text-slate-900 shadow-sm placeholder:text-slate-400"
              />
              <p id="score-value-help" className="mt-2 text-xs leading-5 text-slate-500">
                {direction === 'marks_to_percentile'
                  ? `Enter marks from ${scheme.minMarks} to ${scheme.maxMarks}, in whole-number increments.`
                  : 'Enter a percentile from 0 to 100, using up to two decimal places.'}
              </p>
              {errors.value && (
                <p id="score-value-error" role="alert" className="mt-2 text-sm font-medium text-red-700">{errors.value}</p>
              )}
            </div>
          </div>

          {direction === 'percentile_to_marks' && (
            <div className="mt-5 max-w-xl">
              <label htmlFor="current-mock-marks" className="mb-2 block text-sm font-semibold text-slate-700">
                Current mock score <span className="font-normal text-slate-500">(marks, optional)</span>
              </label>
              <input
                id="current-mock-marks"
                name="currentMockMarks"
                type="number"
                inputMode="decimal"
                min={scheme.minMarks}
                max={scheme.maxMarks}
                step={scheme.step}
                value={currentMockMarks}
                onChange={(event) => {
                  setCurrentMockMarks(event.target.value);
                  setErrors((current) => ({ ...current, currentMockMarks: undefined }));
                }}
                onBlur={() => {
                  const error = validateCurrentMock(currentMockMarks);
                  if (error) setErrors((current) => ({ ...current, currentMockMarks: error }));
                }}
                placeholder={`e.g. ${scoreType === 'total' ? '150' : '60'}`}
                aria-invalid={Boolean(errors.currentMockMarks)}
                aria-describedby={errors.currentMockMarks ? 'current-mock-error' : 'current-mock-help'}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-3 text-sm text-slate-900 shadow-sm placeholder:text-slate-400"
              />
              <p id="current-mock-help" className="mt-2 text-xs leading-5 text-slate-500">
                Adding your current mock score helps the API calculate gaps to planning targets.
              </p>
              {errors.currentMockMarks && (
                <p id="current-mock-error" role="alert" className="mt-2 text-sm font-medium text-red-700">{errors.currentMockMarks}</p>
              )}
            </div>
          )}

          {(selectedCoverageReason || errors.form) && (
            <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900" role="status">
              <strong>{SCORE_TYPE_LABELS[scoreType]} coverage:</strong> {errors.form || selectedCoverageReason}
            </div>
          )}

          {unavailableCoverageList(dataset, coverageByType).length > 0 && (
            <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <h3 className="text-sm font-semibold text-slate-700">Unavailable score types</h3>
              <ul className="mt-2 space-y-1 text-xs leading-5 text-slate-600">
                {unavailableCoverageList(dataset, coverageByType).map(({ type }) => (
                  <li key={type}><strong>{SCORE_TYPE_LABELS[type]}:</strong> {coverageReason(type)}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:items-center">
            <button
              type="submit"
              disabled={isSubmitting || selectedCoverageUnavailable}
              className="rounded-full bg-[#d7ff64] px-5 py-3 text-sm font-bold text-[#11130f] shadow-sm transition hover:bg-[#e5ff9a] focus-visible:outline-[#11130f] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isSubmitting ? 'Calculating estimate…' : 'Calculate historical estimate'}
            </button>
            <p className="text-xs leading-5 text-slate-500">{ESTIMATE_DISCLAIMER}</p>
          </div>
        </form>
      </section>

      {predictionError && (
        <div role="alert" className="mt-6 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          {predictionError}
        </div>
      )}
      {isSubmitting && <p role="status" className="mt-6 text-sm text-slate-500">Calculating historical estimates…</p>}

      {!prediction && !isSubmitting && !predictionError && (
        <section className="mt-6 rounded-3xl border border-dashed border-slate-300 bg-white/60 p-6 text-center">
          <h2 className="text-base font-semibold text-slate-700">Your estimate will appear here</h2>
          <p className="mt-2 text-sm text-slate-500">Submit the form to see historical ranges, target gaps, and supporting shifts.</p>
        </section>
      )}

      {prediction && (
        <section aria-labelledby="prediction-results-heading" aria-live="polite" className="mt-8">
          <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 id="prediction-results-heading" className="text-xl font-bold tracking-tight text-slate-950">Your historical estimate</h2>
              <p className="mt-1 text-sm text-slate-500">Results are based on the selected dataset and historical shifts.</p>
            </div>
            <span className="w-fit text-xs font-medium text-slate-500">Dataset version: {prediction.datasetVersion}</span>
          </div>
          {(prediction.isDemo || prediction.results.some((result) => result.isDemo) || datasetIsDemo) && (
            <p className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm font-medium text-amber-900">
              Demo dataset response — illustrative only, not an official NTA prediction.
            </p>
          )}
          {prediction.modelNote && (
            <p className="mb-4 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm leading-6 text-slate-700">
              <strong>{prediction.results.some((result) => result.fallback) ? 'Numeric fallback' : prediction.model === 'pooled' ? 'Pooled baseline' : 'Separate session model'}:</strong> {prediction.modelNote}
            </p>
          )}
          <div className={prediction.results.length > 1 ? 'grid gap-5 md:grid-cols-2' : 'grid gap-5'}>
            {prediction.results.map((result, index) => (
              <ResultCard
                key={`${result.session}-${result.scoreType}-${index}`}
                result={result}
                isDemo={Boolean(prediction.isDemo || result.isDemo || datasetIsDemo)}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function unavailableCoverageList(
  dataset: DatasetResponse | null,
  coverageByType: Map<ScoreType, DatasetResponse['coverage'][number]>,
): Array<{ type: ScoreType; coverage: DatasetResponse['coverage'][number] | undefined }> {
  if (!dataset) return [];
  return SCORE_TYPES.map((type) => ({ type, coverage: coverageByType.get(type) }))
    .filter(({ type, coverage }) => !coverage || !coverage.available);
}

function ResultCard({ result, isDemo }: { result: PredictionResult; isDemo: boolean }) {
  const invalid = result.status === 'invalid' || !result.inputValid;
  const unsupported = !invalid && (result.status === 'unsupported' || result.status === 'no_data');
  const ok = !invalid && !unsupported && result.status === 'ok';
  const title = invalid
    ? 'Invalid input'
    : unsupported
      ? 'Valid input, but not enough historical data'
      : result.fallback === 'monotonic_curve'
        ? 'Monotonic curve estimate'
        : result.fallback === 'nearest_observed'
          ? 'Indicative numeric fallback'
          : result.fallback === 'pooled'
            ? 'Pooled fallback estimate'
            : 'Historical estimate';

  return (
    <article className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-teal-700">
            {result.session} · {SCORE_TYPE_LABELS[result.scoreType]}
          </p>
          <h3 className="mt-1 text-lg font-bold text-slate-950">{title}</h3>
        </div>
        <div className="flex flex-wrap gap-2">
          <span className="w-fit rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700">
            {result.model === 'pooled' ? 'Pooled baseline' : 'Separate sessions'}
          </span>
          {isDemo && <span className="w-fit rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-800">Demo dataset</span>}
        </div>
      </div>
      <p className="mt-3 text-xs font-medium leading-5 text-slate-500">{ESTIMATE_DISCLAIMER}</p>

      {result.fallback && (
        <div role="status" className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">
          <strong>{result.fallback === 'pooled' ? 'Pooled fallback:' : result.fallback === 'monotonic_curve' ? 'Monotonic curve fallback:' : 'Nearest-observed fallback:'}</strong>{' '}
          {result.fallbackNote || 'This numeric estimate uses a limited-coverage fallback.'}
        </div>
      )}

      {invalid ? (
        <div role="alert" className="mt-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm leading-6 text-red-800">
          <p className="font-semibold">The input could not be validated.</p>
          <p className="mt-1">{result.message || 'Check the entered value and try again.'}</p>
        </div>
      ) : unsupported ? (
        <div role="status" className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900">
          <p className="font-semibold">{UNSUPPORTED_MESSAGE}</p>
          {result.message && result.message !== UNSUPPORTED_MESSAGE && <p className="mt-1">{result.message}</p>}
          <p className="mt-2 text-xs">This is a valid input, but there is not enough historical coverage to estimate it.</p>
        </div>
      ) : ok ? (
        <>
          {result.direction === 'marks_to_percentile' ? (
            <dl className="mt-5 grid gap-3 sm:grid-cols-3">
              <Stat label={result.fallback ? 'Fallback percentile' : 'Estimated percentile'} value={formatNumber(result.medianPercentile)} />
              <Stat
                label={result.fallback && result.percentileRange ? 'Fallback range across shifts' : 'Historical range across shifts'}
                value={result.percentileRange
                  ? `${formatNumber(result.percentileRange.low)}–${formatNumber(result.percentileRange.high)}`
                  : 'Withheld — insufficient shift coverage'}
              />
              <Stat label="Your marks" value={formatNumber(result.selectedMark)} />
            </dl>
          ) : (
            <dl className="mt-5 grid gap-3 sm:grid-cols-3">
              <Stat label={result.fallback ? 'Fallback marks needed' : 'Typical marks needed'} value={formatNumber(result.typicalMarks)} />
              <Stat
                label={result.conservativeMarks !== undefined
                  ? result.fallback ? 'Conservative target (fallback)' : 'Conservative target'
                  : 'Conservative target (typical fallback)'}
                value={formatNumber(result.conservativeMarks ?? result.typicalMarks)}
              />
              <Stat label="Target percentile" value={formatNumber(result.selectedPercentile)} />
            </dl>
          )}

          {result.direction === 'percentile_to_marks' && result.conservativeMarks === undefined && (
            <p className="mt-3 text-xs leading-5 text-slate-500">
              The numeric value above is the typical target; conservative coverage is limited.
            </p>
          )}

          {result.direction === 'percentile_to_marks' && result.currentMockMarks !== undefined && (
            <div className="mt-4 rounded-2xl bg-slate-50 p-4">
              <h4 className="text-sm font-semibold text-slate-700">Gap from your current mock score</h4>
              <dl className="mt-3 grid grid-cols-2 gap-3">
                <Stat label="Typical target gap" value={formatGap(result.typicalGap, result.direction)} />
                <Stat
                  label={result.conservativeMarks !== undefined ? 'Conservative target gap' : 'Typical gap (fallback)'}
                  value={formatGap(
                    result.conservativeMarks !== undefined ? result.conservativeGap : result.typicalGap,
                    result.direction,
                  )}
                />
              </dl>
              <p className="mt-3 text-xs leading-5 text-slate-500">A positive gap means more marks are needed to reach that target.</p>
            </div>
          )}

          <p className="mt-4 text-sm font-semibold text-slate-700">
            {result.fallback === 'nearest_observed'
              ? `${result.supportingShifts} of ${result.eligibleShifts} shifts use the nearest-observed fallback.`
              : result.fallback === 'monotonic_curve'
                ? `${result.supportingShifts} of ${result.eligibleShifts} shifts contribute to the monotonic percentile-anchor curve.`
                : result.fallback === 'pooled'
                  ? `${result.supportingShifts} of ${result.eligibleShifts} pooled shifts support this fallback estimate.`
                  : `${result.supportingShifts} of ${result.eligibleShifts} shifts support this estimate.`}
            {!result.fallback && result.supportingShifts < result.eligibleShifts && (
              <span className="mt-1 block text-xs font-normal leading-5 text-slate-500">
                Only supporting shifts contribute; unsupported shifts are not silently filled in.
              </span>
            )}
          </p>

          {(result.shifts?.length ?? 0) > 0 && (
            <details className="mt-4 rounded-xl border border-slate-200 p-3 text-sm">
              <summary className="cursor-pointer font-semibold text-slate-700">Shift breakdown</summary>
              <ul className="mt-3 space-y-2 text-xs leading-5 text-slate-600">
                {(result.shifts ?? []).map((shift) => (
                  <li key={`${shift.year}-${shift.session}-${shift.shiftId}`} className="flex flex-col gap-1 border-b border-slate-100 pb-2 last:border-0 last:pb-0">
                    <span className="font-medium text-slate-700">{shift.year} {shift.session} · {shift.shiftId}</span>
                    <span>{shift.supported ? 'Supports this estimate' : 'Does not support this estimate'}{shift.reason ? ` — ${shift.reason}` : ''}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}

          {(result.selectedMark !== undefined || result.selectedPercentile !== undefined) && (
            <p className="mt-4 text-xs leading-5 text-slate-500">
              Selected value: {result.selectedMark !== undefined ? `${formatNumber(result.selectedMark)} marks` : 'marks not available'}; {' '}
              {result.selectedPercentile !== undefined ? `${formatNumber(result.selectedPercentile)} percentile` : 'percentile not available'}.
            </p>
          )}
          {(result.chartPoints?.length ?? 0) > 0 ? <PredictionChart result={result} /> : null}
        </>
      ) : null}
      {!ok && (result.chartPoints?.length ?? 0) > 0 ? <PredictionChart result={result} /> : null}
      <p className="mt-5 border-t border-slate-100 pt-3 text-xs leading-5 text-slate-500">Dataset version: {result.datasetVersion}</p>
    </article>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3">
      <dt className="text-xs font-medium leading-5 text-slate-500">{label}</dt>
      <dd className="mt-1 text-lg font-bold tracking-tight text-slate-950">{value}</dd>
    </div>
  );
}

function PredictionChart({ result }: { result: PredictionResult }) {
  const points = [...(result.chartPoints ?? [])].sort((a, b) => a.marks - b.marks);
  if (points.length === 0) return null;

  const width = 640;
  const height = 320;
  const padding = { left: 58, right: 24, top: 24, bottom: 54 };
  const markValues = points.map((point) => point.marks);
  const percentileValues = points.map((point) => point.percentile);
  if (result.selectedMark !== undefined) markValues.push(result.selectedMark);
  if (result.selectedPercentile !== undefined) percentileValues.push(result.selectedPercentile);

  const rawMinMarks = Math.min(...markValues);
  const rawMaxMarks = Math.max(...markValues);
  const rawMinPercentile = Math.min(...percentileValues);
  const rawMaxPercentile = Math.max(...percentileValues);
  const markSpan = rawMaxMarks - rawMinMarks;
  const percentileSpan = rawMaxPercentile - rawMinPercentile;
  const markPadding = markSpan === 0 ? Math.max(1, Math.abs(rawMaxMarks) * 0.05) : markSpan * 0.08;
  const percentilePadding = percentileSpan === 0 ? 5 : percentileSpan * 0.08;
  let xMin = Math.max(0, rawMinMarks - markPadding);
  let xMax = rawMaxMarks + markPadding;
  let yMin = Math.max(0, rawMinPercentile - percentilePadding);
  let yMax = Math.min(100, rawMaxPercentile + percentilePadding);
  if (xMax <= xMin) {
    xMin = Math.max(0, xMin - 1);
    xMax = xMin + 1;
  }
  if (yMax <= yMin) {
    yMin = Math.max(0, yMin - 1);
    yMax = Math.min(100, yMax + 1);
  }
  if (yMax <= yMin) {
    yMin = 0;
    yMax = 100;
  }

  const xScale = (marks: number) => padding.left + ((marks - xMin) / (xMax - xMin)) * (width - padding.left - padding.right);
  const yScale = (percentile: number) => padding.top + (1 - (percentile - yMin) / (yMax - yMin)) * (height - padding.top - padding.bottom);
  const linePath = points.map((point, index) => `${index === 0 ? 'M' : 'L'} ${xScale(point.marks)} ${yScale(point.percentile)}`).join(' ');
  const xTicks = Array.from({ length: 5 }, (_, index) => xMin + ((xMax - xMin) * index) / 4);
  const yTicks = Array.from({ length: 5 }, (_, index) => yMin + ((yMax - yMin) * index) / 4);
  const selectedMark = result.selectedMark;
  const selectedPercentile = result.selectedPercentile;
  const showSelected = selectedMark !== undefined || selectedPercentile !== undefined;
  let nearestPoint = points[0];
  let nearestDistance = Number.POSITIVE_INFINITY;
  for (const point of points) {
    const markDistance = selectedMark === undefined ? 0 : Math.abs(point.marks - selectedMark);
    const percentileDistance = selectedPercentile === undefined ? 0 : Math.abs(point.percentile - selectedPercentile);
    const distance = markDistance + percentileDistance;
    if (distance < nearestDistance) {
      nearestPoint = point;
      nearestDistance = distance;
    }
  }
  const selectedX = selectedMark !== undefined ? xScale(selectedMark) : xScale(nearestPoint.marks);
  const selectedY = selectedPercentile !== undefined ? yScale(selectedPercentile) : yScale(nearestPoint.percentile);

  return (
    <figure className="mt-5 rounded-2xl border border-slate-200 bg-slate-50 p-3">
      <figcaption className="px-1 pb-2">
        <span className="block text-sm font-semibold text-slate-700">Marks versus percentile</span>
        <span className="mt-0.5 block text-xs text-slate-500">Historical chart points from this response</span>
      </figcaption>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-auto w-full"
        role="img"
        aria-label={`Marks versus percentile historical chart. ${showSelected ? 'The selected value is highlighted.' : ''}`}
      >
        <title>Marks versus percentile historical estimate</title>
        <rect x={padding.left} y={padding.top} width={width - padding.left - padding.right} height={height - padding.top - padding.bottom} fill="white" rx="8" />
        {yTicks.map((tick, index) => (
          <g key={`y-${index}`}>
            <line x1={padding.left} x2={width - padding.right} y1={yScale(tick)} y2={yScale(tick)} stroke="#e2e8f0" strokeWidth="1" />
            <text x={padding.left - 9} y={yScale(tick) + 4} textAnchor="end" fontSize="11" fill="#64748b">{formatChartNumber(tick)}</text>
          </g>
        ))}
        {xTicks.map((tick, index) => (
          <g key={`x-${index}`}>
            <line x1={xScale(tick)} x2={xScale(tick)} y1={padding.top} y2={height - padding.bottom} stroke="#f1f5f9" strokeWidth="1" />
            <text x={xScale(tick)} y={height - padding.bottom + 21} textAnchor="middle" fontSize="11" fill="#64748b">{formatChartNumber(tick)}</text>
          </g>
        ))}
        <line x1={padding.left} x2={width - padding.right} y1={height - padding.bottom} y2={height - padding.bottom} stroke="#94a3b8" strokeWidth="1.5" />
        <line x1={padding.left} x2={padding.left} y1={padding.top} y2={height - padding.bottom} stroke="#94a3b8" strokeWidth="1.5" />
        <path d={linePath} fill="none" stroke="#0f766e" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        {points.map((point, index) => (
          <circle key={`${point.marks}-${point.percentile}-${index}`} cx={xScale(point.marks)} cy={yScale(point.percentile)} r="4" fill="#0f766e" stroke="white" strokeWidth="2" />
        ))}
        {showSelected && (
          <g>
            <line x1={selectedX} x2={selectedX} y1={padding.top} y2={height - padding.bottom} stroke="#c2410c" strokeWidth="1.5" strokeDasharray="5 5" />
            <line x1={padding.left} x2={width - padding.right} y1={selectedY} y2={selectedY} stroke="#c2410c" strokeWidth="1.5" strokeDasharray="5 5" />
            <circle cx={selectedX} cy={selectedY} r="9" fill="#ffedd5" stroke="#c2410c" strokeWidth="2" />
            <circle cx={selectedX} cy={selectedY} r="4" fill="#c2410c" />
          </g>
        )}
        <text x={(padding.left + width - padding.right) / 2} y={height - 8} textAnchor="middle" fontSize="12" fontWeight="600" fill="#475569">Marks</text>
        <text x="15" y={height / 2} textAnchor="middle" fontSize="12" fontWeight="600" fill="#475569" transform={`rotate(-90 15 ${height / 2})`}>Percentile</text>
      </svg>
      <p className="px-1 pt-1 text-xs leading-5 text-slate-500">The chart is a visual aid; the numerical results above contain the full estimate.</p>
    </figure>
  );
}

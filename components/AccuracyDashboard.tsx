'use client';

import { useCallback, useEffect, useState } from 'react';
import type {
  AccuracyMetric,
  AccuracyResponse,
  DatasetResponse,
  DatasetVersionSummary,
  Direction,
  ScoreType,
} from '@/lib/types';
import { SCORE_TYPE_LABELS } from '@/lib/scoring';

const directionOptions: Array<{ value: Direction; label: string }> = [
  { value: 'marks_to_percentile', label: 'Marks → Percentile' },
  { value: 'percentile_to_marks', label: 'Percentile → Marks' },
];

const modelOptions = [
  { value: 'separate', label: 'Separate validation' },
  { value: 'pooled', label: 'Pooled validation' },
] as const;

function formatNumber(value: number | undefined, maximumFractionDigits = 2): string {
  if (value === undefined || !Number.isFinite(value)) return 'Not available';
  return value.toLocaleString('en-US', { maximumFractionDigits });
}

function formatInteger(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return 'Not available';
  return value.toLocaleString('en-US', { maximumFractionDigits: 0 });
}

function formatRate(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return 'Not yet validated';
  const percentage = value >= 0 && value <= 1 ? value * 100 : value;
  return `${formatNumber(percentage)}%`;
}

function modelRecommendation(direction: Direction, metrics: AccuracyMetric[], scoreType?: ScoreType): { model: 'separate' | 'pooled' | null; text: string } {
  const scoped = metrics.filter((metric) => metric.direction === direction
    && (scoreType === undefined || metric.scoreType === scoreType));
  const separate = scoped.filter((metric) => metric.model === 'separate');
  const pooled = scoped.find((metric) => metric.model === 'pooled');
  const usable = separate.filter((metric) => metric.validated
    && metric.meanAbsoluteError !== undefined
    && metric.sampleSize > 0
    && metric.predictionCoverage > 0);
  const weight = usable.reduce((sum, metric) => sum + metric.sampleSize * metric.predictionCoverage, 0);
  const separateMae = weight > 0
    ? usable.reduce((sum, metric) => sum + (metric.meanAbsoluteError ?? 0) * metric.sampleSize * metric.predictionCoverage, 0) / weight
    : undefined;
  const pooledMae = pooled?.validated ? pooled.meanAbsoluteError : undefined;
  if (separateMae === undefined || pooledMae === undefined) {
    return { model: null, text: 'Not yet validated — there is insufficient held-out evidence to choose a session model.' };
  }
  if (separateMae < pooledMae) {
    return { model: 'separate', text: `Separate January/April models are better supported (MAE ${formatNumber(separateMae)} versus pooled ${formatNumber(pooledMae)}).` };
  }
  return { model: 'pooled', text: `Pooled baseline is better supported (separate MAE ${formatNumber(separateMae)} versus pooled ${formatNumber(pooledMae)}); predictions will be labeled accordingly.` };
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok) throw new Error(`Request failed (${response.status}).`);
  return (await response.json()) as T;
}

export default function AccuracyDashboard() {
  const [dataset, setDataset] = useState<DatasetResponse | null>(null);
  const [accuracy, setAccuracy] = useState<AccuracyResponse | null>(null);
  const [datasetLoading, setDatasetLoading] = useState(true);
  const [accuracyLoading, setAccuracyLoading] = useState(true);
  const [datasetError, setDatasetError] = useState('');
  const [accuracyError, setAccuracyError] = useState('');

  const loadDatasets = useCallback(async () => {
    setDatasetLoading(true);
    setDatasetError('');
    try {
      setDataset(await fetchJson<DatasetResponse>('/api/datasets'));
    } catch (error) {
      setDatasetError(error instanceof Error ? error.message : 'Unable to load dataset information.');
    } finally {
      setDatasetLoading(false);
    }
  }, []);

  const loadAccuracy = useCallback(async () => {
    setAccuracyLoading(true);
    setAccuracyError('');
    try {
      setAccuracy(await fetchJson<AccuracyResponse>('/api/accuracy'));
    } catch (error) {
      setAccuracyError(error instanceof Error ? error.message : 'Unable to load validation metrics.');
    } finally {
      setAccuracyLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDatasets();
    void loadAccuracy();
  }, [loadDatasets, loadAccuracy]);

  const versions = dataset
    ? dataset.versions.length > 0
      ? dataset.versions
      : dataset.selectedVersion
        ? [dataset.selectedVersion]
        : []
    : [];
  const selectedVersion = dataset?.selectedVersion ?? null;
  const realVersions = versions.filter((version) => !version.isDemo);
  const hasRealPublishedDataset = realVersions.length > 0;
  const showNoRealDataset = Boolean(dataset && !hasRealPublishedDataset);
  const isDemo = Boolean(
    dataset?.isDemo
    || accuracy?.isDemo
    || versions.some((version) => version.isDemo),
  );
  const accuracyIsDemo = Boolean(
    accuracy?.isDemo
    || accuracy?.dataset?.isDemo
    || selectedVersion?.isDemo,
  );
  const metrics = accuracy?.metrics ?? [];

  return (
    <div className="space-y-8">
      {showNoRealDataset && (
        <div role="status" className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900">
          <strong>No non-demo dataset available</strong>
          <p className="mt-1">
            {isDemo
              ? 'The API returned demo data instead. Demo figures below are a labeled preview, not real published data.'
              : 'Publish a real dataset before using these figures as real-world evidence.'}
          </p>
        </div>
      )}

      {isDemo && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900">
          <strong>Demo preview — not real published data.</strong> Demo dataset and validation figures are illustrative only and are never mixed with real responses.
        </div>
      )}

      <p className="text-sm leading-6 text-slate-600">
        Unofficial aggregate thresholds. Missing years or shifts are not estimated.
      </p>

      <section aria-labelledby="datasets-heading" className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 id="datasets-heading" className="text-xl font-bold tracking-tight text-slate-950">Dataset versions</h2>
            <p className="mt-1 text-sm text-slate-500">Selected coverage, sources, sessions, distinct shifts, and demo labeling.</p>
          </div>
          <button
            type="button"
            onClick={() => void loadDatasets()}
            disabled={datasetLoading}
            className="w-fit rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {datasetLoading ? 'Refreshing…' : 'Refresh datasets'}
          </button>
        </div>

        {datasetLoading && !dataset && <p role="status" className="mt-6 text-sm text-slate-500">Loading dataset information…</p>}
        {datasetError && (
          <div role="alert" className="mt-6 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            <p>{datasetError}</p>
            <button type="button" onClick={() => void loadDatasets()} className="mt-3 font-semibold underline underline-offset-4">Try again</button>
          </div>
        )}
        {dataset && (
          <div className="mt-6 space-y-5">
            {selectedVersion && <SelectedDatasetSummary version={selectedVersion} />}
            {versions.length === 0 ? (
              <p className="text-sm text-slate-500">
                {showNoRealDataset ? 'No non-demo dataset available.' : 'No dataset versions are available.'}
              </p>
            ) : (
              <div className="grid gap-4 xl:grid-cols-2">
                {versions.map((version) => <DatasetCard key={version.id} version={version} />)}
              </div>
            )}
            <CoverageTable dataset={dataset} />
          </div>
        )}
        {!datasetLoading && !dataset && !datasetError && <p className="mt-6 text-sm text-slate-500">Dataset information is not available.</p>}
      </section>

      <section aria-labelledby="accuracy-heading" className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="accuracy-heading" className="text-xl font-bold tracking-tight text-slate-950">Validation metrics</h2>
              {accuracyIsDemo && (
                <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-800">Demo — not real-world accuracy</span>
              )}
            </div>
            <p className="mt-1 text-sm text-slate-500">Separate and pooled results for both conversion directions.</p>
          </div>
          <button
            type="button"
            onClick={() => void loadAccuracy()}
            disabled={accuracyLoading}
            className="w-fit rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {accuracyLoading ? 'Refreshing…' : 'Refresh metrics'}
          </button>
        </div>

        {accuracy?.note && <p className="mt-5 rounded-xl bg-slate-50 p-4 text-sm leading-6 text-slate-600">{accuracy.note}</p>}
        {accuracy?.dataset && (
          <p className="mt-4 text-sm text-slate-600">
            Validation dataset: <strong>{accuracy.dataset.label} ({accuracy.dataset.version})</strong>
            {accuracy.dataset.isDemo ? ' — demo only' : ''}
          </p>
        )}
        {showNoRealDataset && (
          <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900">
            No non-demo dataset available. {accuracyIsDemo
              ? 'Any metrics shown below are demo-only and are not real-world accuracy.'
              : 'Validation metrics are not shown as real data.'}
          </p>
        )}
        {accuracyLoading && !accuracy && <p role="status" className="mt-6 text-sm text-slate-500">Loading validation metrics…</p>}
        {accuracyError && (
          <div role="alert" className="mt-6 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            <p>{accuracyError}</p>
            <button type="button" onClick={() => void loadAccuracy()} className="mt-3 font-semibold underline underline-offset-4">Try again</button>
          </div>
        )}
        {accuracy && (!showNoRealDataset || accuracyIsDemo) && (
          <div className="mt-6 space-y-7">
            {directionOptions.map((direction) => (
              <section key={direction.value} aria-labelledby={`direction-${direction.value}`}>
                <h3 id={`direction-${direction.value}`} className="text-lg font-bold text-slate-900">{direction.label}</h3>
                {!metrics.some((metric) => metric.scoreType) && (
                  <p className="mt-2 rounded-xl bg-slate-50 p-3 text-sm leading-6 text-slate-600">
                    {accuracyIsDemo
                      ? 'Demo metrics are illustrative only; no real-world model recommendation is made.'
                      : modelRecommendation(direction.value, metrics).text}
                  </p>
                )}
                <div className="mt-3 grid gap-4 xl:grid-cols-2">
                  {modelOptions.map((model) => (
                    <MetricGroup
                      key={model.value}
                      direction={direction.value}
                      model={model.value}
                      metrics={metrics}
                      isDemo={accuracyIsDemo}
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
        {accuracy && showNoRealDataset && !accuracyIsDemo && (
          <p className="mt-6 text-sm text-slate-500">Validation metrics are unavailable without a non-demo dataset.</p>
        )}
        {!accuracyLoading && !accuracy && !accuracyError && <p className="mt-6 text-sm text-slate-500">Validation metrics are not available.</p>}
      </section>
    </div>
  );
}

function SelectedDatasetSummary({ version }: { version: DatasetVersionSummary }) {
  const requestedYears = Array.from({ length: 10 }, (_, index) => 2017 + index);
  const missingYears = requestedYears.filter((year) => !version.years.includes(year));
  return (
    <section aria-labelledby="selected-dataset-heading" className="rounded-2xl border border-teal-200 bg-teal-50 p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-teal-700">Selected dataset</p>
          <h3 id="selected-dataset-heading" className="mt-1 font-bold text-slate-900">
            {version.label || version.version} <span className="font-normal text-slate-500">({version.version})</span>
          </h3>
        </div>
        <span className={`w-fit rounded-full px-2.5 py-1 text-xs font-bold ${version.isDemo ? 'bg-amber-100 text-amber-800' : 'bg-teal-100 text-teal-800'}`}>
          {version.isDemo ? 'Demo preview — not real' : 'Published unofficial dataset'}
        </span>
      </div>
      <dl className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Detail label="Years" value={version.years.length > 0 ? version.years.join(', ') : 'None reported'} />
        <Detail label="Sessions" value={version.sessions.length > 0 ? version.sessions.join(', ') : 'None reported'} />
        <Detail label="Sources" value={version.sources.length > 0 ? version.sources.join(', ') : 'None reported'} />
        <Detail label="Distinct shifts" value={formatInteger(version.shiftCount)} />
      </dl>
      <p className="mt-4 text-xs leading-5 text-slate-600">
        Distinct shifts are counted by year, session, and shift. Only reported observations are included; missing years or shifts are not estimated.
      </p>
      <p className="mt-2 text-xs font-semibold leading-5 text-amber-800">
        Requested 2017–2026 window — missing years: {missingYears.length > 0 ? missingYears.join(', ') : 'none'}.
      </p>
      <p className="mt-2 text-xs leading-5 text-slate-600">
        Unofficial aggregate thresholds, not official NTA curves.
      </p>
      {version.isDemo && (
        <p className="mt-2 text-xs font-semibold leading-5 text-amber-800">
          This selected dataset is synthetic demo data, not a real published dataset.
        </p>
      )}
    </section>
  );
}

function DatasetCard({ version }: { version: DatasetVersionSummary }) {
  return (
    <article className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h3 className="font-bold text-slate-900">{version.label || version.version}</h3>
          <p className="mt-1 text-xs font-medium text-slate-500">Version {version.version}</p>
        </div>
        <span className={`w-fit rounded-full px-2.5 py-1 text-xs font-bold ${version.isDemo ? 'bg-amber-100 text-amber-800' : 'bg-teal-100 text-teal-800'}`}>
          {version.isDemo ? 'Demo dataset — not real' : 'Published unofficial dataset'}
        </span>
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-3">
        <Detail label="Observations" value={formatInteger(version.observationCount)} />
        <Detail label="Distinct shifts" value={formatInteger(version.shiftCount)} />
        <Detail label="Years" value={version.years.length > 0 ? version.years.join(', ') : 'Not available'} />
        <Detail label="Sessions" value={version.sessions.length > 0 ? version.sessions.join(', ') : 'Not available'} />
      </dl>
      <div className="mt-4 border-t border-slate-200 pt-3">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Sources</h4>
        <p className="mt-1 text-sm leading-6 text-slate-700">{version.sources.length > 0 ? version.sources.join(', ') : 'Not available'}</p>
      </div>
      <div className="mt-3 border-t border-slate-200 pt-3">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Data status</h4>
        <p className="mt-1 text-sm leading-6 text-slate-700">
          {version.isDemo
            ? 'Synthetic demo data only; not real published evidence.'
            : 'Unofficial aggregate thresholds; rights review required.'}
        </p>
      </div>
    </article>
  );
}

function CoverageTable({ dataset }: { dataset: DatasetResponse }) {
  const coverageIsDemo = Boolean(
    dataset.isDemo
    || dataset.selectedVersion?.isDemo
    || (dataset.selectedVersion === null && dataset.versions.length > 0 && dataset.versions.every((version) => version.isDemo)),
  );
  return (
    <div className="rounded-2xl border border-slate-200 p-4">
      <h3 className="font-bold text-slate-900">Score-type coverage</h3>
      <p className="mt-1 text-sm text-slate-500">
        Observation and distinct-shift counts reported by the dataset API. Missing years or shifts are not estimated.
      </p>
      {coverageIsDemo && <p className="mt-2 text-sm font-semibold text-amber-800">Demo coverage only — not real published data.</p>}
      {dataset.coverage.length === 0 ? (
        <p className="mt-4 text-sm text-slate-500">Coverage information is not available.</p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[36rem] border-collapse text-left text-sm">
            <caption className="sr-only">Historical coverage by score type</caption>
            <thead>
              <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                <th scope="col" className="py-2 pr-4 font-semibold">Score type</th>
                <th scope="col" className="py-2 pr-4 font-semibold">Observations</th>
                <th scope="col" className="py-2 pr-4 font-semibold">Distinct shifts</th>
                <th scope="col" className="py-2 pr-4 font-semibold">Status</th>
                <th scope="col" className="py-2 font-semibold">Reason</th>
              </tr>
            </thead>
            <tbody>
              {dataset.coverage.map((coverage) => (
                <tr key={coverage.scoreType} className="border-b border-slate-100 last:border-0">
                  <th scope="row" className="py-3 pr-4 font-semibold text-slate-800">{SCORE_TYPE_LABELS[coverage.scoreType]}</th>
                  <td className="py-3 pr-4 text-slate-600">{formatInteger(coverage.observationCount)}</td>
                  <td className="py-3 pr-4 text-slate-600">{formatInteger(coverage.shiftCount)}</td>
                  <td className="py-3 pr-4">
                    <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${coverageIsDemo || !coverage.available ? 'bg-amber-100 text-amber-800' : 'bg-teal-100 text-teal-800'}`}>
                      {coverageIsDemo ? 'Demo only' : coverage.available ? 'Available' : 'Unavailable'}
                    </span>
                  </td>
                  <td className="py-3 text-slate-600">{coverage.reason || (coverage.available ? '—' : 'No reason provided.')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function MetricGroup({
  direction,
  model,
  metrics,
  isDemo,
}: {
  direction: Direction;
  model: 'separate' | 'pooled';
  metrics: AccuracyMetric[];
  isDemo: boolean;
}) {
  const matching = metrics.filter((metric) => metric.direction === direction && metric.model === model);
  const label = model === 'separate' ? 'Separate validation' : 'Pooled validation';
  const groups = new Map<string, AccuracyMetric[]>();
  for (const metric of matching) {
    const key = metric.scoreType ?? 'unspecified';
    const group = groups.get(key) ?? [];
    group.push(metric);
    groups.set(key, group);
  }
  return (
    <article className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
      <h4 className="font-bold text-slate-900">{label}</h4>
      {matching.length === 0 ? (
        <p className="mt-4 text-sm font-medium text-slate-500">Not yet validated</p>
      ) : (
        <div className="mt-4 space-y-5">
          {[...groups.entries()].map(([key, group]) => {
            const scoreType = group[0]?.scoreType;
            return (
              <div key={key} className="space-y-3">
                <div>
                  <h5 className="text-sm font-bold text-slate-800">
                    {scoreType ? SCORE_TYPE_LABELS[scoreType] : 'Score type not separated'}
                  </h5>
                  <p className="mt-1 text-xs leading-5 text-slate-600">
                    {isDemo
                      ? 'Demo metrics are illustrative only; not real-world accuracy.'
                      : modelRecommendation(direction, matching, scoreType).text}
                  </p>
                </div>
                {group.map((metric, index) => (
                  <MetricCard key={`${metric.session}-${index}`} metric={metric} isDemo={isDemo} />
                ))}
              </div>
            );
          })}
        </div>
      )}
    </article>
  );
}

function MetricCard({ metric, isDemo }: { metric: AccuracyMetric; isDemo: boolean }) {
  const validated = metric.validated;
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <h5 className="font-semibold text-slate-800">
          {metric.scoreType ? `${SCORE_TYPE_LABELS[metric.scoreType]} · ` : ''}{metric.session === 'all' ? 'All sessions' : metric.session}
        </h5>
        <span className={`w-fit rounded-full px-2.5 py-1 text-xs font-bold ${isDemo ? 'bg-amber-100 text-amber-800' : validated ? 'bg-teal-100 text-teal-800' : 'bg-slate-100 text-slate-600'}`}>
          {isDemo ? 'Demo only' : validated ? 'Validated' : 'Not yet validated'}
        </span>
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-3">
        <Detail label="Sample size" value={formatInteger(metric.sampleSize)} />
        <Detail label="Prediction coverage" value={formatRate(metric.predictionCoverage)} />
        <Detail
          label="Mean absolute error"
          value={validated && metric.meanAbsoluteError !== undefined ? formatNumber(metric.meanAbsoluteError) : 'Not yet validated'}
        />
        <Detail
          label="High-percentile sample size"
          value={metric.highPercentileSampleSize !== undefined ? formatInteger(metric.highPercentileSampleSize) : 'Not available'}
        />
        <Detail
          label="High-percentile MAE"
          value={validated && metric.highPercentileMae !== undefined ? formatNumber(metric.highPercentileMae) : 'Not yet validated'}
        />
        <Detail
          label="Conservative hit rate"
          value={metric.conservativeHitRate !== undefined ? formatRate(metric.conservativeHitRate) : 'Not yet validated'}
        />
        <Detail
          label="Conservative sample size"
          value={metric.conservativeSampleSize !== undefined ? formatInteger(metric.conservativeSampleSize) : 'Not available'}
        />
      </dl>
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs font-medium leading-5 text-slate-500">{label}</dt>
      <dd className="mt-1 text-sm font-semibold leading-5 text-slate-900">{value}</dd>
    </div>
  );
}

import { NextResponse } from 'next/server';
import { backtestObservations } from '@/lib/engine';
import { DatasetSelectionError, parseDemoFlag, resolveDataset } from '@/lib/dataset';
import type { AccuracyMetric, AccuracyResponse, Observation, ScoreType } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const accuracyCache = new Map<string, AccuracyMetric[]>();

function metricsFor(
  observations: Observation[],
  version: string,
  scoreTypes: ScoreType[],
): AccuracyMetric[] {
  const key = `${version}:${observations.length}`;
  const cached = accuracyCache.get(key);
  if (cached) return cached;
  const metrics = scoreTypes.length > 0
    ? scoreTypes.flatMap((scoreType) => backtestObservations(observations, scoreType))
    : backtestObservations(observations);
  accuracyCache.set(key, metrics);
  return metrics;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const version = url.searchParams.get('version') ?? url.searchParams.get('datasetVersion') ?? url.searchParams.get('dataset');
  const demo = parseDemoFlag(url.searchParams.get('demo') ?? url.searchParams.get('includeDemo'));

  try {
    const { response, observations } = resolveDataset({ version: version?.trim() || undefined, demo });
    const selected = response.selectedVersion;
    const metrics = metricsFor(observations, selected?.version ?? 'none', selected?.scoreTypes ?? []);
    const note = !selected
      ? 'No dataset observations are available for validation.'
      : selected.isDemo
        ? 'Demo metrics use isolated synthetic rows and are not evidence of real-world accuracy.'
        : 'Forward-chaining backtests on unofficial aggregate thresholds; not official NTA accuracy. Insufficient evidence is reported as not validated.';
    const body: AccuracyResponse = {
      metrics,
      dataset: selected,
      isDemo: response.isDemo,
      note,
    };
    return NextResponse.json(body, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (error instanceof DatasetSelectionError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: 'Unable to calculate accuracy metrics.' }, { status: 500 });
  }
}

import { NextResponse } from 'next/server';
import {
  predictCompareWithNumericFallback,
  predictObservationsWithNumericFallback,
  selectPredictionModel,
} from '@/lib/engine';
import { DatasetSelectionError, parseDemoFlag, resolveDataset } from '@/lib/dataset';
import {
  SCORE_TYPES,
  SESSIONS,
  type Direction,
  type Observation,
  type PredictionResult,
  type PredictRequest,
  type ScoreType,
  type Session,
  type SessionSelection,
} from '@/lib/types';

export const runtime = 'nodejs';

class PredictRequestError extends Error {}

const modelSelectionCache = new Map<string, ReturnType<typeof selectPredictionModel>>();

function modelSelectionFor(
  observations: Observation[],
  direction: Direction,
  scoreType: ScoreType,
  version: string,
): ReturnType<typeof selectPredictionModel> {
  const key = `${version}:${observations.length}:${direction}:${scoreType}`;
  const cached = modelSelectionCache.get(key);
  if (cached) return cached;
  const selection = selectPredictionModel(observations, direction, scoreType);
  modelSelectionCache.set(key, selection);
  return selection;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parsePredictRequest(body: unknown): { input: PredictRequest; demo: boolean } {
  if (!isRecord(body)) throw new PredictRequestError('Request body must be a JSON object.');
  const session = body.session;
  if (session !== 'compare' && (typeof session !== 'string' || !SESSIONS.includes(session as Session))) {
    throw new PredictRequestError('Session must be January, April, or compare.');
  }
  const direction = body.direction;
  if (direction !== 'marks_to_percentile' && direction !== 'percentile_to_marks') {
    throw new PredictRequestError('Direction must be marks_to_percentile or percentile_to_marks.');
  }
  const scoreType = body.scoreType;
  if (typeof scoreType !== 'string' || !SCORE_TYPES.includes(scoreType as ScoreType)) {
    throw new PredictRequestError('Score type must be total, mathematics, physics, or chemistry.');
  }
  if (typeof body.value !== 'number' || !Number.isFinite(body.value)) {
    throw new PredictRequestError('Value must be a finite number.');
  }
  if (
    body.currentMockMarks !== undefined &&
    (typeof body.currentMockMarks !== 'number' || !Number.isFinite(body.currentMockMarks))
  ) {
    throw new PredictRequestError('currentMockMarks must be a finite number when provided.');
  }
  if (
    body.datasetVersion !== undefined &&
    (typeof body.datasetVersion !== 'string' || body.datasetVersion.trim().length === 0)
  ) {
    throw new PredictRequestError('datasetVersion must be a non-empty string when provided.');
  }

  const input: PredictRequest = {
    session: session as SessionSelection,
    direction: direction as Direction,
    scoreType: scoreType as ScoreType,
    value: body.value,
    currentMockMarks: body.currentMockMarks as number | undefined,
    datasetVersion: typeof body.datasetVersion === 'string' ? body.datasetVersion.trim() : undefined,
  };
  const demo =
    body.demo === true ||
    body.includeDemo === true ||
    (typeof body.demo === 'string' && parseDemoFlag(body.demo)) ||
    (typeof body.includeDemo === 'string' && parseDemoFlag(body.includeDemo));
  return { input, demo };
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }

  try {
    const { input, demo: bodyDemo } = parsePredictRequest(body);
    const url = new URL(request.url);
    const queryDemo = parseDemoFlag(url.searchParams.get('demo') ?? url.searchParams.get('includeDemo'));
    const { response, observations } = resolveDataset({ version: input.datasetVersion, demo: bodyDemo || queryDemo });
    const selected = response.selectedVersion;
    if (!selected) {
      return NextResponse.json({ error: 'No published dataset version is available.' }, { status: 404 });
    }

    const selection = modelSelectionFor(observations, input.direction, input.scoreType, selected.version);
    const engineInput = {
      direction: input.direction,
      scoreType: input.scoreType,
      value: input.value,
      currentMockMarks: input.currentMockMarks,
      datasetVersion: selected.version,
      isDemo: selected.isDemo,
      model: selection.model,
    };
    const results: PredictionResult[] = (
      input.session === 'compare'
        ? predictCompareWithNumericFallback(observations, engineInput)
        : [
            predictObservationsWithNumericFallback(observations, {
              ...engineInput,
              session: input.session as Session,
            }),
          ]
    ).map((result) => ({ ...result, modelNote: result.modelNote ?? selection.reason }));
    const fallbackNote = results.find((result) => result.fallback)?.modelNote;

    return NextResponse.json({
      results,
      datasetVersion: selected.version,
      isDemo: selected.isDemo,
      model: selection.model,
      modelNote: fallbackNote ?? selection.reason,
    });
  } catch (error) {
    if (error instanceof PredictRequestError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    if (error instanceof DatasetSelectionError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: 'Unable to generate predictions.' }, { status: 500 });
  }
}

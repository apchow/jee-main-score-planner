import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { isVercelRuntime, seedVercelDatabase } from './vercel';
import { dirname, resolve } from 'node:path';
import {
  SCORE_TYPES,
  SESSIONS,
  type DatasetVersionSummary,
  type Observation,
  type ObservationKind,
  type ScoreType,
  type ScoreTypeCoverage,
  type Session,
  type SourceQuality,
} from './types';

export const DEFAULT_DATABASE_PATH = 'data/jee-score-planner.db';

export interface DatasetQueryOptions {
  /** Allow a specifically requested demo version to be read. */
  includeDemo?: boolean;
  /** Select demo rows when no version is supplied. */
  demo?: boolean;
  /** List/read only demo versions. */
  demoOnly?: boolean;
}

export interface SnakeCaseObservationInput {
  year: number;
  session: Session;
  exam_date: string;
  shift: string;
  score_type: ScoreType;
  raw_marks: number;
  percentile: number;
  source: string;
  source_quality: SourceQuality;
  scoring_scheme_id: string;
  observation_kind?: ObservationKind;
}

export type ObservationInput = Observation | SnakeCaseObservationInput;

export interface InsertDatasetVersionInput {
  version: string;
  label?: string;
  isDemo?: boolean;
  observations: readonly ObservationInput[];
}

export class DatabaseOperationError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'DatabaseOperationError';
    this.code = code;
  }
}

interface DatasetVersionRow {
  id: number | bigint;
  version: string;
  label: string;
  is_demo: number | bigint;
  created_at: string;
}

interface ObservationRow {
  id: number | bigint;
  dataset_version_id: number | bigint;
  year: number;
  session: Session;
  exam_date: string;
  shift: string;
  score_type: ScoreType;
  raw_marks: number;
  percentile: number;
  source: string;
  source_quality: SourceQuality;
  scoring_scheme_id: string;
  observation_kind: ObservationKind;
  created_at?: string;
}

interface CoverageRow {
  observation_count: number | bigint;
  shift_count: number | bigint;
  percentile_min?: number | bigint | null;
  percentile_max?: number | bigint | null;
}

let database: DatabaseSync | null = null;
let activeDatabasePath: string | null = null;

function includeDemo(options: DatasetQueryOptions | boolean | undefined): boolean {
  if (options === true) return true;
  if (!options || typeof options === 'boolean') return false;
  return options.includeDemo === true || options.demo === true || options.demoOnly === true;
}

function demoOnly(options: DatasetQueryOptions | boolean | undefined): boolean {
  if (typeof options !== 'object' || options === null) return false;
  // demo:true is a demo-only selection; includeDemo:true is the separate
  // opt-in that permits reading either kind of version.
  return options.demoOnly === true || (options.demo === true && options.includeDemo !== true);
}

function demoSelectedWithoutVersion(options: DatasetQueryOptions | boolean | undefined): boolean {
  return typeof options === 'object' && options !== null && options.demo === true;
}

export function getDatabasePath(): string {
  const configured = process.env.DATABASE_PATH?.trim() || DEFAULT_DATABASE_PATH;
  // Vercel functions have no durable local disk. Use a fresh read-only
  // in-memory snapshot unless a custom database path was explicitly supplied.
  if (isVercelRuntime() && (!process.env.DATABASE_PATH?.trim() || configured === DEFAULT_DATABASE_PATH)) {
    return ':memory:';
  }
  if (configured === ':memory:') return configured;
  // DatabaseSync resolves relative paths against process.cwd(). Returning the
  // configured path directly avoids dynamic filesystem tracing in serverless builds.
  return configured;
}

function findSchemaPath(): string {
  const candidates = [resolve(process.cwd(), 'database', 'schema.sql')];
  // This fallback also makes direct tsx/vitest scripts work when they are
  // launched from a nested directory. Next.js normally uses the cwd candidate.
  if (typeof __dirname !== 'undefined') {
    candidates.push(resolve(__dirname, '..', 'database', 'schema.sql'));
  }
  const schemaPath = candidates.find((candidate) => existsSync(candidate));
  if (!schemaPath) {
    throw new Error(`Unable to find database/schema.sql (tried ${candidates.join(', ')}).`);
  }
  return schemaPath;
}

function initialize(connection: DatabaseSync): void {
  connection.exec('PRAGMA foreign_keys = ON;');
  connection.exec('PRAGMA busy_timeout = 5000;');
  connection.exec(readFileSync(findSchemaPath(), 'utf8'));
}

/** Return the process-wide connection, creating and initializing it lazily. */
export function getDatabase(): DatabaseSync {
  const path = getDatabasePath();
  if (database && activeDatabasePath === path) return database;
  if (database) closeDatabase();

  if (path !== ':memory:') {
    mkdirSync(dirname(path), { recursive: true });
  }

  const connection = new DatabaseSync(path);
  try {
    initialize(connection);
    if (path === ':memory:' && isVercelRuntime()) {
      seedVercelDatabase(connection);
    }
  } catch (error) {
    connection.close();
    throw error;
  }
  database = connection;
  activeDatabasePath = path;
  return connection;
}

/** Close the connection so scripts and tests can change DATABASE_PATH safely. */
export function closeDatabase(): void {
  const connection = database;
  database = null;
  activeDatabasePath = null;
  if (connection) connection.close();
}

// Short aliases are convenient in seed/demo scripts.
export const getDb = getDatabase;
export const openDatabase = getDatabase;
export const closeDb = closeDatabase;

function asRow<T>(value: unknown): T | undefined {
  return value as T | undefined;
}

function asRows<T>(value: unknown): T[] {
  return (value as T[] | undefined) ?? [];
}

function versionFilter(options: DatasetQueryOptions | boolean | undefined, alias = ''): string {
  const prefix = alias ? `${alias}.` : '';
  if (demoOnly(options) || demoSelectedWithoutVersion(options)) {
    return `WHERE ${prefix}is_demo = 1`;
  }
  if (!includeDemo(options)) return `WHERE ${prefix}is_demo = 0`;
  return '';
}

function summaryForRow(connection: DatabaseSync, row: DatasetVersionRow): DatasetVersionSummary {
  const id = Number(row.id);
  const stats = asRow<CoverageRow>(
    connection
      .prepare(
        `SELECT COUNT(*) AS observation_count,
                COUNT(DISTINCT year || '|' || session || '|' || shift) AS shift_count
         FROM observations WHERE dataset_version_id = ?`,
      )
      .get(id),
  );
  const years = asRows<{ year: number }>(
    connection.prepare('SELECT DISTINCT year FROM observations WHERE dataset_version_id = ? ORDER BY year').all(id),
  ).map((entry) => Number(entry.year));
  const sessionRows = asRows<{ session: Session }>(
    connection.prepare('SELECT DISTINCT session FROM observations WHERE dataset_version_id = ?').all(id),
  ).map((entry) => entry.session);
  const sourceRows = asRows<{ source: string }>(
    connection.prepare('SELECT DISTINCT source FROM observations WHERE dataset_version_id = ? ORDER BY source').all(id),
  ).map((entry) => entry.source);
  const scoreTypeRows = asRows<{ score_type: ScoreType }>(
    connection.prepare('SELECT DISTINCT score_type FROM observations WHERE dataset_version_id = ?').all(id),
  ).map((entry) => entry.score_type);

  return {
    id,
    version: row.version,
    label: row.label,
    isDemo: Number(row.is_demo) === 1,
    observationCount: Number(stats?.observation_count ?? 0),
    shiftCount: Number(stats?.shift_count ?? 0),
    years,
    sessions: SESSIONS.filter((session) => sessionRows.includes(session)),
    sources: sourceRows,
    scoreTypes: SCORE_TYPES.filter((scoreType) => scoreTypeRows.includes(scoreType)),
    createdAt: row.created_at,
  };
}

function versionRowById(connection: DatabaseSync, id: number): DatasetVersionRow | undefined {
  return asRow<DatasetVersionRow>(
    connection.prepare('SELECT id, version, label, is_demo, created_at FROM dataset_versions WHERE id = ?').get(id),
  );
}

export function getDatasetVersion(
  version: string,
  options: DatasetQueryOptions | boolean = {},
): DatasetVersionSummary | null {
  if (!version) return null;
  const connection = getDatabase();
  const filter = versionFilter(options);
  const row = asRow<DatasetVersionRow>(
    connection
      .prepare(`SELECT id, version, label, is_demo, created_at FROM dataset_versions WHERE version = ? ${filter.replace('WHERE', 'AND')}`)
      .get(version),
  );
  return row ? summaryForRow(connection, row) : null;
}

export function listDatasetVersions(
  options: DatasetQueryOptions | boolean = {},
): DatasetVersionSummary[] {
  const connection = getDatabase();
  const filter = versionFilter(options);
  const rows = asRows<DatasetVersionRow>(
    connection
      .prepare(
        `SELECT id, version, label, is_demo, created_at
         FROM dataset_versions ${filter}
         ORDER BY created_at DESC, id DESC`,
      )
      .all(),
  );
  return rows.map((row) => summaryForRow(connection, row));
}

function resolveVersionRow(
  connection: DatabaseSync,
  version: string | undefined,
  options: DatasetQueryOptions | boolean,
): DatasetVersionRow | undefined {
  if (version) {
    const filter = versionFilter(options);
    return asRow<DatasetVersionRow>(
      connection
        .prepare(`SELECT id, version, label, is_demo, created_at FROM dataset_versions WHERE version = ? ${filter.replace('WHERE', 'AND')}`)
        .get(version),
    );
  }

  const demo = demoSelectedWithoutVersion(options);
  const filter = demoOnly(options)
    ? 'WHERE is_demo = 1'
    : demo
      ? 'WHERE is_demo = 1'
      : includeDemo(options)
        ? ''
        : 'WHERE is_demo = 0';
  return asRow<DatasetVersionRow>(
    connection
      .prepare(
        `SELECT id, version, label, is_demo, created_at FROM dataset_versions ${filter} ORDER BY created_at DESC, id DESC LIMIT 1`,
      )
      .get(),
  );
}

function observationFromRow(row: ObservationRow): Observation {
  return {
    id: Number(row.id),
    datasetVersionId: Number(row.dataset_version_id),
    year: Number(row.year),
    session: row.session,
    examDate: row.exam_date,
    shift: row.shift,
    scoreType: row.score_type,
    rawMarks: Number(row.raw_marks),
    percentile: Number(row.percentile),
    source: row.source,
    sourceQuality: row.source_quality,
    scoringSchemeId: row.scoring_scheme_id,
    observationKind: row.observation_kind,
  };
}

/**
 * Read one version's observations. Demo rows are returned only when the
 * caller explicitly opts in; an omitted version selects the latest real version
 * unless demo:true is explicitly supplied.
 */
export function getObservationsByVersion(
  version?: string,
  options: DatasetQueryOptions | boolean = {},
): Observation[] {
  const connection = getDatabase();
  const row = resolveVersionRow(connection, version, options);
  if (!row || (Number(row.is_demo) === 1 && !includeDemo(options))) return [];
  return asRows<ObservationRow>(
    connection
      .prepare('SELECT * FROM observations WHERE dataset_version_id = ? ORDER BY id')
      .all(Number(row.id)),
  ).map(observationFromRow);
}

export const getObservationsForVersion = getObservationsByVersion;
export const getObservations = getObservationsByVersion;

function emptyCoverage(reason: string): ScoreTypeCoverage[] {
  return SCORE_TYPES.map((scoreType) => ({
    scoreType,
    observationCount: 0,
    shiftCount: 0,
    available: false,
    reason: `${reason} (${scoreType}).`,
  }));
}

/** Coverage is always calculated for one isolated version, never across versions. */
export function getCoverageMetadata(
  version?: string,
  options: DatasetQueryOptions | boolean = {},
): ScoreTypeCoverage[] {
  const connection = getDatabase();
  const row = resolveVersionRow(connection, version, options);
  if (!row || (Number(row.is_demo) === 1 && !includeDemo(options))) {
    return emptyCoverage('No published dataset selected');
  }

  return SCORE_TYPES.map((scoreType) => {
    const stats = asRow<CoverageRow>(
      connection
        .prepare(
          `SELECT COUNT(*) AS observation_count,
                  COUNT(DISTINCT year || '|' || session || '|' || shift) AS shift_count,
                  MIN(percentile) AS percentile_min,
                  MAX(percentile) AS percentile_max
           FROM observations WHERE dataset_version_id = ? AND score_type = ?`,
        )
        .get(Number(row.id), scoreType),
    );
    const observationCount = Number(stats?.observation_count ?? 0);
    const shiftCount = Number(stats?.shift_count ?? 0);
    const available = observationCount > 0 && shiftCount > 0;
    const percentileMin = observationCount === 0 || stats?.percentile_min == null
      ? undefined
      : Number(stats.percentile_min);
    const percentileMax = observationCount === 0 || stats?.percentile_max == null
      ? undefined
      : Number(stats.percentile_max);
    return {
      scoreType,
      observationCount,
      shiftCount,
      percentileMin,
      percentileMax,
      available,
      reason: available
        ? `${observationCount} observations across ${shiftCount} shifts; published percentile range ${percentileMin ?? 'unknown'}–${percentileMax ?? 'unknown'}.`
        : `No observations available for ${scoreType} in this dataset.`,
    };
  });
}

export const getCoverage = getCoverageMetadata;
export const getDatasetCoverage = getCoverageMetadata;

function normalizeObservation(input: ObservationInput): Observation {
  if ('examDate' in input) return input;
  return {
    year: input.year,
    session: input.session,
    examDate: input.exam_date,
    shift: input.shift,
    scoreType: input.score_type,
    rawMarks: input.raw_marks,
    percentile: input.percentile,
    source: input.source,
    sourceQuality: input.source_quality,
    scoringSchemeId: input.scoring_scheme_id,
    observationKind:
      input.observation_kind ?? (input.source_quality === 'official' ? 'final_key_official' : 'unofficial_estimate'),
  };
}

function isDuplicateVersionError(error: unknown): boolean {
  return error instanceof Error && /UNIQUE constraint failed: dataset_versions\.version/i.test(error.message);
}

/**
 * Insert a version and all of its observations atomically. The returned
 * summary includes the generated database id and coverage counts.
 */
export function insertDatasetVersion(input: InsertDatasetVersionInput): DatasetVersionSummary;
export function insertDatasetVersion(
  version: string,
  label: string,
  observations: readonly ObservationInput[],
  isDemo?: boolean,
): DatasetVersionSummary;
export function insertDatasetVersion(
  inputOrVersion: InsertDatasetVersionInput | string,
  label?: string,
  observations: readonly ObservationInput[] = [],
  isDemo = false,
): DatasetVersionSummary {
  if (isVercelRuntime()) {
    throw new DatabaseOperationError(
      'READ_ONLY_DEPLOYMENT',
      'Dataset publishing is disabled on Vercel because its filesystem is not persistent. Use a managed database for writable deployments.',
    );
  }
  const input: InsertDatasetVersionInput =
    typeof inputOrVersion === 'string'
      ? { version: inputOrVersion, label, observations, isDemo }
      : inputOrVersion;
  const version = input.version.trim();
  const normalizedLabel = (input.label?.trim() || version);
  if (!version) throw new DatabaseOperationError('INVALID_VERSION', 'Dataset version is required.');
  if (version.length > 200) {
    throw new DatabaseOperationError('INVALID_VERSION', 'Dataset version must be 200 characters or fewer.');
  }
  if (normalizedLabel.length > 300) {
    throw new DatabaseOperationError('INVALID_LABEL', 'Dataset label must be 300 characters or fewer.');
  }

  // Normalize before starting the transaction so malformed script input cannot
  // leave a half-written version behind.
  const normalizedObservations = input.observations.map(normalizeObservation);
  const connection = getDatabase();
  const existing = connection.prepare('SELECT id FROM dataset_versions WHERE version = ?').get(version);
  if (existing) {
    throw new DatabaseOperationError('DUPLICATE_VERSION', `Dataset version "${version}" already exists.`);
  }

  let transactionOpen = false;
  let versionId = 0;
  try {
    connection.exec('BEGIN IMMEDIATE');
    transactionOpen = true;
    const result = connection
      .prepare('INSERT INTO dataset_versions (version, label, is_demo) VALUES (?, ?, ?)')
      .run(version, normalizedLabel, input.isDemo ? 1 : 0);
    versionId = Number(result.lastInsertRowid);
    const insertObservation = connection.prepare(
      `INSERT INTO observations (
        dataset_version_id, year, session, exam_date, shift, score_type,
        raw_marks, percentile, source, source_quality, scoring_scheme_id, observation_kind
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const observation of normalizedObservations) {
      insertObservation.run(
        versionId,
        observation.year,
        observation.session,
        observation.examDate,
        observation.shift,
        observation.scoreType,
        observation.rawMarks,
        observation.percentile,
        observation.source,
        observation.sourceQuality,
        observation.scoringSchemeId,
        observation.observationKind,
      );
    }
    connection.exec('COMMIT');
    transactionOpen = false;
  } catch (error) {
    if (transactionOpen) {
      try {
        connection.exec('ROLLBACK');
      } catch {
        // Preserve the original error if rollback itself fails.
      }
    }
    if (isDuplicateVersionError(error)) {
      throw new DatabaseOperationError('DUPLICATE_VERSION', `Dataset version "${version}" already exists.`);
    }
    throw error;
  }

  const row = versionRowById(connection, versionId);
  if (!row) throw new DatabaseOperationError('INSERT_FAILED', 'The dataset version could not be read after insertion.');
  return summaryForRow(connection, row);
}

export const insertDataset = insertDatasetVersion;
export const publishDataset = insertDatasetVersion;

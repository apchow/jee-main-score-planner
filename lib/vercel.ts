import type { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { validateCsv } from './csv';

/**
 * Vercel sets VERCEL=1 in serverless functions. VERCEL_ENV is included as a
 * fallback for compatible function runtimes.
 */
export function isVercelRuntime(): boolean {
  return process.env.VERCEL === '1' || process.env.VERCEL === 'true' || Boolean(process.env.VERCEL_ENV);
}

interface VercelDatasetDefinition {
  version: string;
  label: string;
  file: string;
}

// Keep these versions and labels aligned with scripts/seed_*.ts. The CSVs are
// validated again at runtime so a bad snapshot cannot be deployed silently.
const VERCEL_DATASETS: readonly VercelDatasetDefinition[] = [
  {
    version: 'published-2025-2026-v1',
    label: 'Mixed third-party thresholds and model-based estimates (2025–2026; unofficial; rights/conflict review required)',
    file: 'real-observations.csv',
  },
  {
    version: 'published-2023-2026-v2',
    label: 'Unofficial historical thresholds (2023 January, 2025–2026; mixed sources; rights/conflict review required)',
    file: 'real-observations-expanded.csv',
  },
  {
    version: 'published-2020-2026-v3',
    label: 'Unofficial historical thresholds (2020 January, 2023 January, 2025–2026; mixed sources; rights/conflict review required)',
    file: 'real-observations-historical.csv',
  },
  {
    version: 'published-2020-2026-v4',
    label: 'Unofficial historical thresholds (2020 January, 2023 January, 2025–2026; limited 2026 January 21 subject estimates)',
    file: 'real-observations-subjects-combined.csv',
  },
];

/**
 * Seed a fresh in-memory SQLite connection from the validated CSV snapshots.
 * This is intended only for Vercel's read-only public deployment. Writes are
 * rejected by lib/db.ts because Vercel's filesystem is not durable.
 */
export function seedVercelDatabase(connection: DatabaseSync): void {
  const existing = connection.prepare('SELECT COUNT(*) AS count FROM dataset_versions').get() as { count: number | bigint };
  if (Number(existing.count) > 0) return;

  const insertVersion = connection.prepare(
    'INSERT INTO dataset_versions (version, label, is_demo) VALUES (?, ?, 0)',
  );
  const insertObservation = connection.prepare(
    `INSERT INTO observations (
      dataset_version_id, year, session, exam_date, shift, score_type,
      raw_marks, percentile, source, source_quality, scoring_scheme_id, observation_kind
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );

  connection.exec('BEGIN IMMEDIATE');
  try {
    for (const definition of VERCEL_DATASETS) {
      const csvPath = resolve(process.cwd(), 'data', definition.file);
      const validation = validateCsv(readFileSync(csvPath, 'utf8'));
      if (!validation.valid) {
        const details = validation.errors
          .map((error) => `row ${error.row}${error.column ? ` (${error.column})` : ''}: ${error.message}`)
          .join('\n');
        throw new Error(`Vercel dataset ${definition.version} is invalid: ${definition.file}\n${details}`);
      }

      const result = insertVersion.run(definition.version, definition.label);
      const versionId = Number(result.lastInsertRowid);
      for (const observation of validation.rows) {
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
    }
    connection.exec('COMMIT');
  } catch (error) {
    connection.exec('ROLLBACK');
    throw error;
  }
}

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { validateCsv } from '../lib/csv';
import {
  closeDatabase,
  getDatabase,
  insertDatasetVersion,
  listDatasetVersions,
} from '../lib/db';

const VERSION = 'published-2025-2026-v1';
const LABEL = 'Mixed third-party thresholds and model-based estimates (2025–2026; unofficial; rights/conflict review required)';

async function main() {
  try {
    const csvPath = resolve(process.cwd(), 'data/real-observations.csv');
    const validation = validateCsv(readFileSync(csvPath, 'utf8'));
    if (!validation.valid) {
      const details = validation.errors
        .map((error) => `row ${error.row}${error.column ? ` (${error.column})` : ''}: ${error.message}`)
        .join('\n');
      throw new Error(
        `Real CSV is invalid; refusing to seed ${VERSION} ` +
          `(${validation.rowCount}/${validation.totalRows} rows accepted).\n${details}`,
      );
    }

    // Include demo metadata so an accidental demo/version-name collision is
    // reported rather than overwritten. Other versions are never modified.
    const existing = listDatasetVersions({ includeDemo: true }).find(
      (item) => item.version === VERSION,
    );
    if (existing) {
      if (existing.isDemo) {
        throw new Error(`Refusing to replace demo version ${VERSION}.`);
      }
      if (existing.observationCount !== validation.rows.length) {
        throw new Error(
          `Version ${VERSION} already exists with ${existing.observationCount} rows; ` +
            `CSV contains ${validation.rows.length}. Refusing to overwrite it.`,
        );
      }
      if (existing.label !== LABEL) {
        getDatabase().prepare('UPDATE dataset_versions SET label = ? WHERE id = ?').run(LABEL, existing.id);
      }
      console.log(
        `Real version ${VERSION} already exists (${existing.observationCount} rows); observations are unchanged.`,
      );
      return;
    }

    const dataset = insertDatasetVersion({
      version: VERSION,
      label: LABEL,
      isDemo: false,
      observations: validation.rows,
    });
    console.log(`Seeded ${dataset.observationCount} real observations as non-demo ${dataset.version}.`);
  } finally {
    closeDatabase();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});

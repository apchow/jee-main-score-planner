import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { validateCsv } from '../lib/csv';
import {
  closeDatabase,
  getDatabase,
  insertDatasetVersion,
  listDatasetVersions,
} from '../lib/db';

const VERSION = 'published-2020-2026-v3';
const LABEL = 'Unofficial historical thresholds (2020 January, 2023 January, 2025–2026; mixed sources; rights/conflict review required)';

async function main() {
  try {
    const csvPath = resolve(process.cwd(), 'data/real-observations-historical.csv');
    const validation = validateCsv(readFileSync(csvPath, 'utf8'));
    if (!validation.valid) {
      const details = validation.errors
        .map((error) => `row ${error.row}${error.column ? ` (${error.column})` : ''}: ${error.message}`)
        .join('\n');
      throw new Error(`Historical CSV is invalid; refusing to seed ${VERSION}.\n${details}`);
    }

    const existing = listDatasetVersions({ includeDemo: true }).find((item) => item.version === VERSION);
    if (existing) {
      if (existing.isDemo) throw new Error(`Refusing to replace demo version ${VERSION}.`);
      if (existing.observationCount !== validation.rows.length) {
        throw new Error(
          `Version ${VERSION} already exists with ${existing.observationCount} rows; ` +
            `CSV contains ${validation.rows.length}. Refusing to overwrite it.`,
        );
      }
      if (existing.label !== LABEL) {
        getDatabase().prepare('UPDATE dataset_versions SET label = ? WHERE id = ?').run(LABEL, existing.id);
      }
      console.log(`Historical version ${VERSION} already exists (${existing.observationCount} rows); observations are unchanged.`);
      return;
    }

    const dataset = insertDatasetVersion({
      version: VERSION,
      label: LABEL,
      isDemo: false,
      observations: validation.rows,
    });
    console.log(`Seeded ${dataset.observationCount} non-demo observations as ${dataset.version}.`);
  } finally {
    closeDatabase();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});

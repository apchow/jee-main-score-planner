import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  closeDatabase,
  getCoverageMetadata,
  getDatasetVersion,
  getObservationsByVersion,
  insertDatasetVersion,
  listDatasetVersions,
} from '../lib/db';
import type { Observation } from '../lib/types';

function observation(year: number, session: 'January' | 'April', marks: number, percentile: number): Observation {
  return {
    year,
    session,
    examDate: `${year}-${session === 'January' ? '01' : '04'}-15`,
    shift: 'Shift 1',
    scoreType: 'total',
    rawMarks: marks,
    percentile,
    source: 'Database test',
    sourceQuality: 'unofficial',
    scoringSchemeId: 'jee_main_paper1_total_v1',
    observationKind: 'unofficial_estimate',
  };
}

describe('SQLite dataset isolation', () => {
  let directory: string;
  let previousPath: string | undefined;

  beforeEach(() => {
    closeDatabase();
    previousPath = process.env.DATABASE_PATH;
    directory = mkdtempSync(join(tmpdir(), 'jee-planner-db-'));
    process.env.DATABASE_PATH = join(directory, 'test.db');
  });

  afterEach(() => {
    closeDatabase();
    rmSync(directory, { recursive: true, force: true });
    if (previousPath === undefined) delete process.env.DATABASE_PATH;
    else process.env.DATABASE_PATH = previousPath;
  });

  it('never returns real rows through a demo-only query', () => {
    const rows = [observation(2024, 'January', 100, 50), observation(2025, 'April', 200, 90)];
    insertDatasetVersion({ version: 'real-test', observations: rows });
    insertDatasetVersion({ version: 'demo-test', isDemo: true, observations: rows });

    expect(listDatasetVersions().map((item) => item.version)).toEqual(['real-test']);
    expect(listDatasetVersions({ demo: true }).map((item) => item.version)).toEqual(['demo-test']);
    expect(listDatasetVersions({ includeDemo: true })).toHaveLength(2);
    expect(getDatasetVersion('real-test', { demo: true })).toBeNull();
    expect(getObservationsByVersion('real-test', { demo: true })).toEqual([]);
    expect(getObservationsByVersion('demo-test', { demo: true })).toHaveLength(2);
  });

  it('counts distinct year/session shifts rather than repeated shift labels', () => {
    insertDatasetVersion({
      version: 'shift-count-test',
      observations: [observation(2024, 'January', 100, 50), observation(2025, 'April', 200, 90)],
    });
    expect(listDatasetVersions()[0].shiftCount).toBe(2);
    expect(getCoverageMetadata()[0].shiftCount).toBe(2);
  });
});

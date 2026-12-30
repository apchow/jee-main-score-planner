import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  closeDatabase,
  getDatabasePath,
  getObservationsByVersion,
  insertDatasetVersion,
  listDatasetVersions,
} from '../lib/db';

function restoreEnv(name: string, value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

describe('Vercel read-only runtime', () => {
  let previousVercel: string | undefined;
  let previousVercelEnv: string | undefined;
  let previousPath: string | undefined;

  beforeEach(() => {
    closeDatabase();
    previousVercel = process.env.VERCEL;
    previousVercelEnv = process.env.VERCEL_ENV;
    previousPath = process.env.DATABASE_PATH;
    process.env.VERCEL = '1';
    delete process.env.VERCEL_ENV;
    process.env.DATABASE_PATH = ':memory:';
  });

  afterEach(() => {
    closeDatabase();
    restoreEnv('VERCEL', previousVercel);
    restoreEnv('VERCEL_ENV', previousVercelEnv);
    restoreEnv('DATABASE_PATH', previousPath);
  });

  it('seeds every validated snapshot and rejects writes', () => {
    expect(getDatabasePath()).toBe(':memory:');
    const versions = listDatasetVersions();
    expect(versions.map((version) => version.version)).toEqual([
      'published-2020-2026-v4',
      'published-2020-2026-v3',
      'published-2023-2026-v2',
      'published-2025-2026-v1',
    ]);
    expect(versions.find((version) => version.version === 'published-2020-2026-v4')?.observationCount).toBe(605);
    expect(getObservationsByVersion('published-2020-2026-v4')).toHaveLength(605);
    expect(() => insertDatasetVersion({ version: 'vercel-write-test', observations: [] })).toThrowError(/disabled on Vercel/);
  });

  it('uses the in-memory snapshot when the local default path is present', () => {
    process.env.DATABASE_PATH = 'data/jee-score-planner.db';
    expect(getDatabasePath()).toBe(':memory:');
    expect(listDatasetVersions()[0]?.version).toBe('published-2020-2026-v4');
  });
});

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS dataset_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  version TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  is_demo INTEGER NOT NULL DEFAULT 0 CHECK (is_demo IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS observations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  dataset_version_id INTEGER NOT NULL REFERENCES dataset_versions(id) ON DELETE CASCADE,
  year INTEGER NOT NULL,
  session TEXT NOT NULL CHECK (session IN ('January', 'April')),
  exam_date TEXT NOT NULL,
  shift TEXT NOT NULL,
  score_type TEXT NOT NULL CHECK (score_type IN ('total', 'mathematics', 'physics', 'chemistry')),
  raw_marks REAL NOT NULL,
  percentile REAL NOT NULL CHECK (percentile >= 0 AND percentile <= 100),
  source TEXT NOT NULL,
  source_quality TEXT NOT NULL CHECK (source_quality IN ('official', 'unofficial')),
  scoring_scheme_id TEXT NOT NULL,
  observation_kind TEXT NOT NULL CHECK (observation_kind IN ('final_key_official', 'unofficial_estimate')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_observations_dataset ON observations(dataset_version_id);
CREATE INDEX IF NOT EXISTS idx_observations_curve ON observations(dataset_version_id, session, score_type, scoring_scheme_id, year, shift);

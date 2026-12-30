export const SESSIONS = ['January', 'April'] as const;
export type Session = (typeof SESSIONS)[number];
export type SessionSelection = Session | 'compare';

export const SCORE_TYPES = ['total', 'mathematics', 'physics', 'chemistry'] as const;
export type ScoreType = (typeof SCORE_TYPES)[number];

export type Direction = 'marks_to_percentile' | 'percentile_to_marks';
export type PredictionModel = 'separate' | 'pooled';
export type PredictionFallback = 'pooled' | 'nearest_observed' | 'monotonic_curve';
export type SourceQuality = 'official' | 'unofficial';
export type ObservationKind = 'final_key_official' | 'unofficial_estimate';

export interface Observation {
  id?: number;
  datasetVersionId?: number;
  year: number;
  session: Session;
  examDate: string;
  shift: string;
  scoreType: ScoreType;
  rawMarks: number;
  percentile: number;
  source: string;
  sourceQuality: SourceQuality;
  scoringSchemeId: string;
  observationKind: ObservationKind;
}

export interface DatasetVersionSummary {
  id: number;
  version: string;
  label: string;
  isDemo: boolean;
  observationCount: number;
  shiftCount: number;
  years: number[];
  sessions: Session[];
  sources: string[];
  scoreTypes: ScoreType[];
  createdAt: string;
}

export interface ScoreTypeCoverage {
  scoreType: ScoreType;
  observationCount: number;
  shiftCount: number;
  percentileMin?: number;
  percentileMax?: number;
  available: boolean;
  reason: string;
}

export interface DatasetResponse {
  versions: DatasetVersionSummary[];
  selectedVersion: DatasetVersionSummary | null;
  coverage: ScoreTypeCoverage[];
  isDemo: boolean;
  demoMode: boolean;
}

export interface ChartPoint {
  marks: number;
  percentile: number;
}

export interface ShiftEstimate {
  shiftId: string;
  year: number;
  session: Session;
  supported: boolean;
  percentile?: number;
  marks?: number;
  reason?: string;
}

export interface PredictionResult {
  session: Session;
  scoreType: ScoreType;
  direction: Direction;
  model: PredictionModel;
  modelNote?: string;
  fallback?: PredictionFallback;
  fallbackNote?: string;
  status: 'ok' | 'unsupported' | 'invalid' | 'no_data';
  inputValid: boolean;
  message?: string;
  medianPercentile?: number;
  percentileRange?: { low: number; high: number };
  typicalMarks?: number;
  conservativeMarks?: number;
  supportingShifts: number;
  eligibleShifts: number;
  shifts: ShiftEstimate[];
  chartPoints: ChartPoint[];
  selectedMark?: number;
  selectedPercentile?: number;
  currentMockMarks?: number;
  typicalGap?: number;
  conservativeGap?: number;
  datasetVersion: string;
  isDemo: boolean;
}

export interface PredictRequest {
  session: SessionSelection;
  direction: Direction;
  scoreType: ScoreType;
  value: number;
  currentMockMarks?: number;
  datasetVersion?: string;
}

export interface PredictResponse {
  results: PredictionResult[];
  datasetVersion: string;
  isDemo: boolean;
  model?: PredictionModel;
  modelNote?: string;
}

export interface AccuracyMetric {
  direction: Direction;
  model: PredictionModel;
  session: Session | 'all';
  scoreType?: ScoreType;
  sampleSize: number;
  predictionCoverage: number;
  meanAbsoluteError?: number;
  highPercentileSampleSize?: number;
  highPercentileMae?: number;
  conservativeHitRate?: number;
  conservativeSampleSize?: number;
  validated: boolean;
}

export interface AccuracyResponse {
  metrics: AccuracyMetric[];
  dataset: DatasetVersionSummary | null;
  isDemo: boolean;
  note: string;
}

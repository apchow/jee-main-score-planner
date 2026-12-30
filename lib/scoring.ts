import type { ScoreType } from './types';

export interface ScoringScheme {
  id: string;
  scoreType: ScoreType;
  label: string;
  minMarks: number;
  maxMarks: number;
  step: number;
}

export const SCORING_SCHEMES: ScoringScheme[] = [
  {
    id: 'jee_main_paper1_total_v1',
    scoreType: 'total',
    label: 'JEE Main Paper 1 total — 300 marks',
    minMarks: 0,
    maxMarks: 300,
    step: 1,
  },
  {
    id: 'jee_main_paper1_subject_v1',
    scoreType: 'mathematics',
    label: 'JEE Main Paper 1 subject — 100 marks',
    minMarks: 0,
    maxMarks: 100,
    step: 1,
  },
];

export const SCORE_TYPE_LABELS: Record<ScoreType, string> = {
  total: 'Total',
  mathematics: 'Mathematics',
  physics: 'Physics',
  chemistry: 'Chemistry',
};

export function schemesForScoreType(scoreType: ScoreType): ScoringScheme[] {
  if (scoreType === 'total') return SCORING_SCHEMES.filter((scheme) => scheme.scoreType === 'total');
  return [
    {
      ...SCORING_SCHEMES[1],
      scoreType,
    },
  ];
}

export function isCompatibleScheme(scoreType: ScoreType, scoringSchemeId: string): boolean {
  return schemesForScoreType(scoreType).some((scheme) => scheme.id === scoringSchemeId);
}

export function validateMarks(scoreType: ScoreType, value: number): string | null {
  const scheme = schemesForScoreType(scoreType)[0];
  if (!Number.isFinite(value)) return 'Enter a valid number of marks.';
  if (value < scheme.minMarks || value > scheme.maxMarks) {
    return `Marks for ${SCORE_TYPE_LABELS[scoreType]} must be between ${scheme.minMarks} and ${scheme.maxMarks}.`;
  }
  if (Math.abs(value / scheme.step - Math.round(value / scheme.step)) > 1e-8) {
    return `${SCORE_TYPE_LABELS[scoreType]} marks must use whole-number increments under ${scheme.id}.`;
  }
  return null;
}

export function validatePercentile(value: number): string | null {
  if (!Number.isFinite(value)) return 'Enter a valid percentile.';
  if (value < 0 || value > 100) return 'Percentile must be between 0 and 100.';
  if (Math.abs(value * 100 - Math.round(value * 100)) > 1e-8) {
    return 'Percentile must use no more than two decimal places.';
  }
  return null;
}

export function maxGapForScoreType(scoreType: ScoreType): number {
  return scoreType === 'total' ? 40 : 15;
}

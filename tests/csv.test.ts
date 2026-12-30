import { describe, expect, it } from 'vitest';
import { REQUIRED_CSV_COLUMNS, validateCsv } from '../lib/csv';

const header = REQUIRED_CSV_COLUMNS.join(',');
const validRow = [
  '2024', 'January', '2024-01-15', 'Shift 1', 'total', '100', '50',
  'Synthetic test', 'unofficial', 'jee_main_paper1_total_v1',
];

function csv(rows: string[][]): string {
  return [header, ...rows.map((row) => row.join(','))].join('\n') + '\n';
}

describe('CSV validation', () => {
  it('accepts matched observations and a cutoff-only row', () => {
    const result = validateCsv(csv([
      validRow,
      ['2024', 'January', '2024-01-15', 'Shift 1', 'total', '200', '90', 'Synthetic test', 'unofficial', 'jee_main_paper1_total_v1'],
    ]));
    expect(result.valid).toBe(true);
    expect(result.rows).toHaveLength(2);

    const cutoff = validateCsv(csv([validRow]));
    expect(cutoff.valid).toBe(true);
    expect(cutoff.rows[0].rawMarks).toBe(100);
  });

  it('flags exact duplicates and contradictory values with row numbers', () => {
    const duplicate = validateCsv(csv([validRow, validRow]));
    expect(duplicate.valid).toBe(false);
    expect(duplicate.errors.some((error) => error.code === 'DUPLICATE_OBSERVATION' && error.row === 3)).toBe(true);

    const contradiction = validateCsv(csv([
      validRow,
      ['2024', 'January', '2024-01-15', 'Shift 1', 'total', '100', '51', 'Synthetic test', 'unofficial', 'jee_main_paper1_total_v1'],
    ]));
    expect(contradiction.errors.some((error) => error.code === 'CONTRADICTORY_PERCENTILE')).toBe(true);

    const plateau = validateCsv(csv([
      validRow,
      ['2024', 'January', '2024-01-15', 'Shift 1', 'total', '120', '50', 'Synthetic test', 'unofficial', 'jee_main_paper1_total_v1'],
    ]));
    expect(plateau.valid).toBe(true);
    expect(plateau.rows).toHaveLength(2);
  });

  it('reports missing shifts, invalid scoring values, and incompatible schemes', () => {
    const missingShift = validateCsv(csv([
      ['2024', 'January', '2024-01-15', '', 'total', '100', '50', 'Synthetic test', 'unofficial', 'jee_main_paper1_total_v1'],
    ]));
    expect(missingShift.errors.some((error) => error.code === 'MISSING_SHIFT')).toBe(true);

    const invalid = validateCsv(csv([
      ['2024', 'January', '2024-01-15', 'Shift 1', 'total', '301', '50', 'Synthetic test', 'unofficial', 'jee_main_paper1_total_v1'],
      ['2024', 'January', '2024-01-15', 'Shift 2', 'mathematics', '50', '101', 'Synthetic test', 'unofficial', 'jee_main_paper1_total_v1'],
    ]));
    expect(invalid.errors.some((error) => error.code === 'INVALID_MARKS')).toBe(true);
    expect(invalid.errors.some((error) => error.code === 'INVALID_PERCENTILE')).toBe(true);
    expect(invalid.errors.some((error) => error.code === 'INCOMPATIBLE_SCHEME')).toBe(true);
  });

  it('parses quoted fields and rejects candidate identifier columns', () => {
    const quoted = validateCsv(csv([
      ['2024', 'January', '2024-01-15', 'Shift 1', 'total', '100', '50', '"Synthetic, test"', 'unofficial', 'jee_main_paper1_total_v1'],
    ]));
    expect(quoted.valid).toBe(true);
    expect(quoted.rows[0].source).toBe('Synthetic, test');

    const identifier = validateCsv(`${header},roll_number\n${validRow.join(',')},ABC123\n`);
    expect(identifier.valid).toBe(false);
    expect(identifier.errors.some((error) => error.code === 'UNSUPPORTED_COLUMN')).toBe(true);
  });
});

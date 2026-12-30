import {
  SCORE_TYPES,
  SESSIONS,
  type Observation,
  type ObservationKind,
  type ScoreType,
  type Session,
  type SourceQuality,
} from './types';
import { isCompatibleScheme, validateMarks, validatePercentile } from './scoring';

export const REQUIRED_CSV_COLUMNS = [
  'year',
  'session',
  'exam_date',
  'shift',
  'score_type',
  'raw_marks',
  'percentile',
  'source',
  'source_quality',
  'scoring_scheme_id',
] as const;

export const OPTIONAL_CSV_COLUMNS = ['observation_kind'] as const;
export const CSV_COLUMNS = [...REQUIRED_CSV_COLUMNS, ...OPTIONAL_CSV_COLUMNS] as const;

export interface CsvError {
  /** Physical CSV line number, including the header line. */
  row: number;
  column?: string;
  code: string;
  message: string;
}

export interface CsvRecord {
  row: number;
  fields: string[];
}

export interface CsvValidationResult {
  valid: boolean;
  /** Valid, normalized observations. The result is not publishable while errors exist. */
  rows: Observation[];
  errors: CsvError[];
  rowCount: number;
  totalRows: number;
}

export interface ParsedCsvRecords {
  records: CsvRecord[];
  errors: CsvError[];
}

function parserError(row: number, message: string): CsvError {
  return { row, column: undefined, code: 'MALFORMED_CSV', message };
}

/**
 * Parse CSV without losing quoted commas, escaped quotes, or quoted newlines.
 * The returned row numbers are physical line numbers, which makes errors useful
 * in an editor as well as in the admin preview.
 */
export function parseCsvRecords(input: string): ParsedCsvRecords {
  const text = input.replace(/^\uFEFF/, '');
  const records: CsvRecord[] = [];
  const errors: CsvError[] = [];
  let record: string[] = [];
  let field = '';
  let inQuotes = false;
  let quoteClosed = false;
  let touched = false;
  let line = 1;
  let recordStart = 1;
  let index = 0;

  const finishRecord = () => {
    record.push(field);
    if (touched || record.some((value) => value.trim().length > 0)) {
      records.push({ row: recordStart, fields: record });
    }
    record = [];
    field = '';
    quoteClosed = false;
    touched = false;
  };

  while (index < text.length) {
    const character = text[index];

    if (inQuotes) {
      if (character === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 2;
          touched = true;
          continue;
        }
        inQuotes = false;
        quoteClosed = true;
        index += 1;
        continue;
      }
      if (character === '\r' || character === '\n') {
        const length = character === '\r' && text[index + 1] === '\n' ? 2 : 1;
        field += length === 2 ? '\r\n' : character;
        line += 1;
        index += length;
        touched = true;
        continue;
      }
      field += character;
      touched = true;
      index += 1;
      continue;
    }

    if (character === ',' || character === '\r' || character === '\n') {
      if (character === ',') {
        record.push(field);
        field = '';
        quoteClosed = false;
        touched = true;
        index += 1;
        continue;
      }
      const length = character === '\r' && text[index + 1] === '\n' ? 2 : 1;
      finishRecord();
      line += 1;
      recordStart = line;
      index += length;
      continue;
    }

    if (quoteClosed) {
      // Whitespace between a closing quote and a delimiter is harmless.
      if (character === ' ' || character === '\t') {
        index += 1;
        continue;
      }
      errors.push(parserError(recordStart, 'Unexpected content after a closing quote.'));
      field += character;
      quoteClosed = false;
      touched = true;
      index += 1;
      continue;
    }

    if (character === '"') {
      if (field.trim().length === 0) {
        // Permit whitespace before a quoted field, but do not retain it as data.
        field = '';
        inQuotes = true;
        touched = true;
        index += 1;
        continue;
      }
      errors.push(parserError(recordStart, 'Unexpected quote in an unquoted field.'));
      field += character;
      touched = true;
      index += 1;
      continue;
    }

    field += character;
    touched = true;
    index += 1;
  }

  if (inQuotes) {
    errors.push(parserError(recordStart, 'Unclosed quoted field.'));
  }
  if (touched || record.length > 0 || field.length > 0 || inQuotes) {
    finishRecord();
  }

  return { records, errors };
}

function isValidIsoDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function key(values: Array<string | number>): string {
  return JSON.stringify(values);
}

function isOneOf<T extends string>(values: readonly T[], value: string): value is T {
  return (values as readonly string[]).includes(value);
}

/**
 * Validate an observations CSV and return normalized Observation rows.
 * No candidate, roll-number, registration, or other identifier column is
 * accepted; only the documented observation fields are read.
 */
export function validateCsv(input: string): CsvValidationResult {
  const parsed = parseCsvRecords(input);
  const errors: CsvError[] = [...parsed.errors];
  const parserErrorRows = new Set(parsed.errors.map((error) => error.row));

  if (parsed.records.length === 0) {
    errors.push({
      row: 1,
      column: undefined,
      code: 'MISSING_HEADER',
      message: 'CSV is empty. Add the required header and observation rows.',
    });
    return { valid: false, rows: [], errors, rowCount: 0, totalRows: 0 };
  }

  const headerRecord = parsed.records[0];
  const headers = headerRecord.fields.map((header, index) => {
    const value = header.trim();
    return index === 0 ? value.replace(/^\uFEFF/, '') : value;
  });
  const headerErrors: CsvError[] = [];
  const seenHeaders = new Set<string>();

  for (const required of REQUIRED_CSV_COLUMNS) {
    if (!headers.includes(required)) {
      headerErrors.push({
        row: headerRecord.row,
        column: required,
        code: 'MISSING_COLUMN',
        message: `Missing required column "${required}".`,
      });
    }
  }
  for (const header of headers) {
    if (!header) continue;
    if (seenHeaders.has(header)) {
      headerErrors.push({
        row: headerRecord.row,
        column: header,
        code: 'DUPLICATE_COLUMN',
        message: `Duplicate column "${header}".`,
      });
    }
    seenHeaders.add(header);
    if (!(CSV_COLUMNS as readonly string[]).includes(header)) {
      headerErrors.push({
        row: headerRecord.row,
        column: header,
        code: 'UNSUPPORTED_COLUMN',
        message: `Unsupported column "${header}". Only documented observation fields are accepted; candidate identifiers are not collected.`,
      });
    }
  }

  if (headerErrors.length > 0 || parserErrorRows.has(headerRecord.row)) {
    errors.push(...headerErrors);
    return {
      valid: false,
      rows: [],
      errors,
      rowCount: 0,
      totalRows: Math.max(0, parsed.records.length - 1),
    };
  }

  const rows: Observation[] = [];
  const dataRecords = parsed.records.slice(1);
  const pointByKey = new Map<string, Observation>();
  const examDateByShift = new Map<string, string>();

  for (const record of dataRecords) {
    if (parserErrorRows.has(record.row)) continue;
    const rowErrorsBefore = errors.length;
    const fail = (column: string | undefined, code: string, message: string) => {
      errors.push({ row: record.row, column, code, message });
    };

    if (record.fields.length !== headers.length) {
      fail(
        undefined,
        'COLUMN_COUNT',
        `Expected ${headers.length} columns but found ${record.fields.length}.`,
      );
      continue;
    }

    const value = (column: string): string => {
      const columnIndex = headers.indexOf(column);
      return columnIndex >= 0 ? (record.fields[columnIndex] ?? '').trim() : '';
    };

    const yearText = value('year');
    const year = Number(yearText);
    const yearValid = /^\d{4}$/.test(yearText) && Number.isInteger(year) && year >= 1900 && year <= 2100;
    if (!yearValid) {
      fail('year', 'INVALID_YEAR', 'Year must be a four-digit calendar year between 1900 and 2100.');
    }

    const sessionText = value('session');
    const sessionValid = isOneOf(SESSIONS, sessionText);
    if (!sessionValid) {
      fail('session', 'INVALID_SESSION', 'Session must be exactly January or April.');
    }

    const examDate = value('exam_date');
    const examDateValid = isValidIsoDate(examDate);
    if (!examDateValid) {
      fail('exam_date', 'INVALID_DATE', 'Exam date must be a real date in YYYY-MM-DD format.');
    } else if (yearValid && examDate.slice(0, 4) !== yearText) {
      fail('exam_date', 'DATE_YEAR_MISMATCH', 'Exam date year must match the year column.');
    }

    const shift = value('shift');
    if (!shift) {
      fail('shift', 'MISSING_SHIFT', 'Shift ID is required; use a non-empty shift identifier.');
    }

    const scoreTypeText = value('score_type');
    const scoreTypeValid = isOneOf(SCORE_TYPES, scoreTypeText);
    if (!scoreTypeValid) {
      fail(
        'score_type',
        'INVALID_SCORE_TYPE',
        'Score type must be total, mathematics, physics, or chemistry.',
      );
    }

    const rawMarksText = value('raw_marks');
    const rawMarks = Number(rawMarksText);
    const rawMarksValid = rawMarksText.length > 0 && Number.isFinite(rawMarks);
    if (!rawMarksValid) {
      fail('raw_marks', 'INVALID_MARKS', 'Raw marks must be a finite number.');
    } else if (scoreTypeValid) {
      const markError = validateMarks(scoreTypeText, rawMarks);
      if (markError) fail('raw_marks', 'INVALID_MARKS', markError);
    }

    const percentileText = value('percentile');
    const percentile = Number(percentileText);
    const percentileValid = percentileText.length > 0 && Number.isFinite(percentile);
    if (!percentileValid) {
      fail('percentile', 'INVALID_PERCENTILE', 'Percentile must be a finite number.');
    } else {
      const percentileError = validatePercentile(percentile);
      if (percentileError) {
        fail('percentile', 'INVALID_PERCENTILE', percentileError);
      }
    }

    const source = value('source');
    if (!source) fail('source', 'MISSING_SOURCE', 'Source is required; identify the dataset or publication.');

    const sourceQualityText = value('source_quality');
    const sourceQualityValid = isOneOf(['official', 'unofficial'] as const, sourceQualityText);
    if (!sourceQualityValid) {
      fail('source_quality', 'INVALID_SOURCE_QUALITY', 'Source quality must be official or unofficial.');
    }

    const scoringSchemeId = value('scoring_scheme_id');
    if (!scoringSchemeId) {
      fail('scoring_scheme_id', 'MISSING_SCHEME', 'Scoring scheme ID is required.');
    } else if (scoreTypeValid && !isCompatibleScheme(scoreTypeText, scoringSchemeId)) {
      fail(
        'scoring_scheme_id',
        'INCOMPATIBLE_SCHEME',
        `Scoring scheme "${scoringSchemeId}" is not compatible with score type "${scoreTypeText}".`,
      );
    }

    const observationKindText = value('observation_kind');
    const observationKindValid =
      observationKindText.length === 0 ||
      isOneOf(['final_key_official', 'unofficial_estimate'] as const, observationKindText);
    if (!observationKindValid) {
      fail(
        'observation_kind',
        'INVALID_OBSERVATION_KIND',
        'Observation kind must be final_key_official or unofficial_estimate.',
      );
    }

    const expectedKind: ObservationKind =
      sourceQualityText === 'official' ? 'final_key_official' : 'unofficial_estimate';
    if (
      sourceQualityValid &&
      observationKindText.length > 0 &&
      observationKindValid &&
      observationKindText !== expectedKind
    ) {
      fail(
        'observation_kind',
        'CONTRADICTORY_SOURCE_KIND',
        `Official source quality requires final_key_official; unofficial source quality requires unofficial_estimate (expected ${expectedKind}).`,
      );
    }

    if (errors.length !== rowErrorsBefore) continue;

    const observation: Observation = {
      year,
      session: sessionText as Session,
      examDate,
      shift,
      scoreType: scoreTypeText as ScoreType,
      rawMarks,
      percentile,
      source,
      sourceQuality: sourceQualityText as SourceQuality,
      scoringSchemeId,
      observationKind: (observationKindText || expectedKind) as ObservationKind,
    };

    const shiftKey = key([observation.year, observation.session, observation.shift]);
    const previousExamDate = examDateByShift.get(shiftKey);
    if (previousExamDate && previousExamDate !== observation.examDate) {
      fail(
        'exam_date',
        'CONTRADICTORY_SHIFT_DATE',
        `Conflicting exam dates for ${observation.year} ${observation.session} ${observation.shift}: ${previousExamDate} and ${observation.examDate}.`,
      );
      continue;
    }
    examDateByShift.set(shiftKey, observation.examDate);

    const curveValues: Array<string | number> = [
      observation.year,
      observation.session,
      observation.shift,
      observation.scoreType,
      observation.scoringSchemeId,
    ];
    const pointKey = key([...curveValues, observation.rawMarks]);
    const previousPoint = pointByKey.get(pointKey);
    if (previousPoint) {
      if (previousPoint.percentile !== observation.percentile) {
        fail(
          'percentile',
          'CONTRADICTORY_PERCENTILE',
          `Contradictory percentile for the same year/session/shift/score/scheme and raw marks ${observation.rawMarks}: ${previousPoint.percentile} versus ${observation.percentile}.`,
        );
      } else {
        fail(
          undefined,
          'DUPLICATE_OBSERVATION',
          `Duplicate observation for ${observation.year} ${observation.session} ${observation.shift}, ${observation.scoreType}, ${observation.scoringSchemeId}, raw marks ${observation.rawMarks}.`,
        );
      }
      continue;
    }

    // Equal percentiles at different marks are valid plateaus; the engine
    // deliberately supports non-decreasing curves. Only conflicting values
    // for the same raw-mark point are contradictory.
    pointByKey.set(pointKey, observation);
    rows.push(observation);
  }

  if (dataRecords.length === 0) {
    errors.push({
      row: headerRecord.row,
      column: undefined,
      code: 'EMPTY_DATASET',
      message: 'CSV contains a header but no observation rows.',
    });
  }

  return {
    valid: errors.length === 0 && rows.length > 0,
    rows,
    errors,
    rowCount: rows.length,
    totalRows: dataRecords.length,
  };
}

export const parseCsv = validateCsv;
export const parseCSV = validateCsv;
export const validateCSV = validateCsv;
export const validateObservationsCsv = validateCsv;
export const CSV_REQUIRED_COLUMNS = REQUIRED_CSV_COLUMNS;

export function csvToObservations(input: string): Observation[] {
  const result = validateCsv(input);
  if (!result.valid) {
    const details = result.errors
      .map((error) => `row ${error.row}${error.column ? ` (${error.column})` : ''}: ${error.message}`)
      .join('; ');
    throw new Error(`Invalid observations CSV. ${details}`);
  }
  return result.rows;
}

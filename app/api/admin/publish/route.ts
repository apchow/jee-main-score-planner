import { NextResponse } from 'next/server';
import { isAdminAuthenticated } from '@/lib/auth';
import { validateCsv } from '@/lib/csv';
import { DatabaseOperationError, insertDatasetVersion } from '@/lib/db';

export const runtime = 'nodejs';

interface PublishInput {
  csv: string;
  version: string;
  label?: string;
  isDemo: boolean;
}

function demoValue(value: unknown): boolean {
  return value === true || value === 1 || (typeof value === 'string' && ['1', 'true', 'yes', 'on'].includes(value.toLowerCase()));
}

async function readPublishInput(request: Request): Promise<PublishInput> {
  let csv: unknown;
  let version: unknown;
  let label: unknown;
  let isDemo: unknown;
  const contentType = request.headers.get('content-type') ?? '';

  if (contentType.includes('multipart/form-data') || contentType.includes('application/x-www-form-urlencoded')) {
    const form = await request.formData();
    const uploaded = form.get('file');
    csv = uploaded && typeof uploaded !== 'string' ? await uploaded.text() : form.get('csv') ?? form.get('content');
    version = form.get('version') ?? form.get('datasetVersion');
    label = form.get('label');
    isDemo = form.get('isDemo') ?? form.get('demo');
  } else {
    const body = (await request.json()) as {
      csv?: unknown;
      content?: unknown;
      data?: unknown;
      version?: unknown;
      datasetVersion?: unknown;
      label?: unknown;
      isDemo?: unknown;
      demo?: unknown;
    };
    csv = typeof body.csv === 'string' ? body.csv : typeof body.content === 'string' ? body.content : body.data;
    version = body.version ?? body.datasetVersion;
    label = body.label;
    isDemo = body.isDemo ?? body.demo;
  }

  if (typeof csv !== 'string') throw new Error('Provide CSV text or choose a CSV file.');
  if (typeof version !== 'string' || !version.trim()) throw new Error('Dataset version is required.');
  return {
    csv,
    version: version.trim(),
    label: typeof label === 'string' ? label.trim() : undefined,
    isDemo: demoValue(isDemo),
  };
}

export async function POST(request: Request) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: 'Admin authentication required.' }, { status: 401 });
  }

  let input: PublishInput;
  try {
    input = await readPublishInput(request);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to read the publish request.' },
      { status: 400 },
    );
  }

  // Validation is deliberately completed before opening the write transaction.
  const validation = validateCsv(input.csv);
  if (!validation.valid) {
    return NextResponse.json(
      {
        error: 'CSV validation failed; nothing was published.',
        errors: validation.errors,
        rowCount: validation.rowCount,
        totalRows: validation.totalRows,
      },
      { status: 400 },
    );
  }

  try {
    const dataset = insertDatasetVersion({
      version: input.version,
      label: input.label,
      isDemo: input.isDemo,
      observations: validation.rows,
    });
    return NextResponse.json(
      {
        ok: true,
        dataset,
        version: dataset.version,
        isDemo: dataset.isDemo,
        observationCount: dataset.observationCount,
      },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof DatabaseOperationError && error.code === 'READ_ONLY_DEPLOYMENT') {
      return NextResponse.json({ error: error.message, code: error.code }, { status: 503 });
    }
    if (error instanceof DatabaseOperationError && error.code === 'DUPLICATE_VERSION') {
      return NextResponse.json({ error: error.message, code: 'DUPLICATE_VERSION' }, { status: 409 });
    }
    if (error instanceof DatabaseOperationError && error.code.startsWith('INVALID_')) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: 400 });
    }
    // SQLite constraint errors are client-data errors, not server crashes.
    if (error instanceof Error && /constraint failed/i.test(error.message)) {
      return NextResponse.json({ error: `Dataset could not be published: ${error.message}` }, { status: 400 });
    }
    return NextResponse.json({ error: 'Unable to publish the dataset.' }, { status: 500 });
  }
}

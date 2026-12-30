import { NextResponse } from 'next/server';
import { isAdminAuthenticated } from '@/lib/auth';
import { validateCsv } from '@/lib/csv';

export const runtime = 'nodejs';

async function readCsv(request: Request): Promise<string> {
  const contentType = request.headers.get('content-type') ?? '';
  if (contentType.includes('multipart/form-data') || contentType.includes('application/x-www-form-urlencoded')) {
    const form = await request.formData();
    const uploaded = form.get('file');
    if (uploaded && typeof uploaded !== 'string') return uploaded.text();
    const csv = form.get('csv') ?? form.get('content');
    if (typeof csv === 'string') return csv;
    throw new Error('Choose a CSV file or provide CSV text.');
  }

  const body = (await request.json()) as { csv?: unknown; content?: unknown; data?: unknown };
  const csv = typeof body.csv === 'string' ? body.csv : typeof body.content === 'string' ? body.content : body.data;
  if (typeof csv !== 'string') throw new Error('Provide CSV text in the csv field.');
  return csv;
}

export async function POST(request: Request) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: 'Admin authentication required.' }, { status: 401 });
  }

  let csv: string;
  try {
    csv = await readCsv(request);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to read the CSV upload.' },
      { status: 400 },
    );
  }

  const result = validateCsv(csv);
  return NextResponse.json({
    valid: result.valid,
    errors: result.errors,
    rowCount: result.rowCount,
    totalRows: result.totalRows,
    preview: result.rows.slice(0, 25),
  });
}

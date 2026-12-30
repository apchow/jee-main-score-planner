import { NextResponse } from 'next/server';
import { DatasetSelectionError, parseDemoFlag, resolveDataset } from '@/lib/dataset';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const url = new URL(request.url);
  const version = url.searchParams.get('version') ?? url.searchParams.get('datasetVersion') ?? url.searchParams.get('dataset');
  const demo = parseDemoFlag(url.searchParams.get('demo') ?? url.searchParams.get('includeDemo'));

  try {
    const { response } = resolveDataset({ version: version?.trim() || undefined, demo });
    return NextResponse.json(response, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (error instanceof DatasetSelectionError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: 'Unable to load dataset metadata.' }, { status: 500 });
  }
}

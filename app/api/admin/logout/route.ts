import { NextResponse } from 'next/server';
import { clearAdminSessionCookie } from '@/lib/auth';

export const runtime = 'nodejs';

async function logout() {
  await clearAdminSessionCookie();
  return NextResponse.json(
    { ok: true, authenticated: false },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}

export async function POST() {
  return logout();
}

// Also support a simple link/form GET without weakening any protected route.
export async function GET() {
  return logout();
}

import { NextResponse } from 'next/server';
import { getAdminStatus, setAdminSessionCookie, verifyAdminPassword } from '@/lib/auth';

export const runtime = 'nodejs';

const noStore = { 'Cache-Control': 'no-store' };

export async function GET() {
  return NextResponse.json(await getAdminStatus(), { headers: noStore });
}

export async function POST(request: Request) {
  if (!process.env.ADMIN_PASSWORD) {
    return NextResponse.json({ error: 'Admin login is not configured.' }, { status: 503, headers: noStore });
  }

  let password: unknown;
  try {
    const contentType = request.headers.get('content-type') ?? '';
    if (contentType.includes('application/x-www-form-urlencoded') || contentType.includes('multipart/form-data')) {
      const form = await request.formData();
      password = form.get('password');
    } else {
      const body = (await request.json()) as { password?: unknown };
      password = body.password;
    }
  } catch {
    return NextResponse.json({ error: 'Send a JSON or form body with a password.' }, { status: 400, headers: noStore });
  }

  if (!verifyAdminPassword(password)) {
    return NextResponse.json({ error: 'Invalid password.' }, { status: 401, headers: noStore });
  }

  await setAdminSessionCookie();
  return NextResponse.json({ ok: true, authenticated: true }, { headers: noStore });
}

import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';

export const ADMIN_SESSION_COOKIE = 'jee_main_admin_session';
export const ADMIN_SESSION_MAX_AGE_SECONDS = 8 * 60 * 60;

function secureCookie(): boolean {
  const configured = process.env.COOKIE_SECURE?.trim().toLowerCase();
  if (configured === 'true') return true;
  if (configured === 'false') return false;
  return process.env.NODE_ENV === 'production';
}

interface AdminSessionPayload {
  sub: 'admin';
  iat: number;
  exp: number;
}

let randomLocalSecret: string | null = null;

function sessionSecret(): string {
  const configured = process.env.ADMIN_SESSION_SECRET?.trim();
  if (configured) return configured;

  // Derive a stable local key from the configured password when no separate
  // secret was supplied. If both are absent, use a process-local random key;
  // there is deliberately no hard-coded fallback secret.
  const password = process.env.ADMIN_PASSWORD;
  if (password) {
    return createHash('sha256').update(`jee-main-admin-session:${password}`).digest('hex');
  }
  if (!randomLocalSecret) randomLocalSecret = randomBytes(32).toString('hex');
  return randomLocalSecret;
}

function signature(payload: string): string {
  return createHmac('sha256', sessionSecret()).update(payload).digest('base64url');
}

function safeEqual(left: Buffer, right: Buffer): boolean {
  return left.length === right.length && timingSafeEqual(left, right);
}

export function verifyAdminPassword(password: unknown): boolean {
  const configured = process.env.ADMIN_PASSWORD;
  if (!configured || typeof password !== 'string') return false;
  return safeEqual(Buffer.from(configured), Buffer.from(password));
}

/** Create a compact HMAC-signed session token. `now` is milliseconds. */
export function createAdminSessionToken(now: number = Date.now()): string {
  const issuedAt = Math.floor(now / 1000);
  const payload: AdminSessionPayload = {
    sub: 'admin',
    iat: issuedAt,
    exp: issuedAt + ADMIN_SESSION_MAX_AGE_SECONDS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${encodedPayload}.${signature(encodedPayload)}`;
}

/** Verify the signature, subject, and expiry. `now` is milliseconds. */
export function verifyAdminSessionToken(token: string | undefined, now: number = Date.now()): boolean {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [encodedPayload, suppliedSignature] = parts;
  if (!encodedPayload || !suppliedSignature) return false;
  if (!safeEqual(Buffer.from(signature(encodedPayload)), Buffer.from(suppliedSignature))) return false;

  try {
    const payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')) as Partial<AdminSessionPayload>;
    return (
      payload.sub === 'admin' &&
      typeof payload.iat === 'number' &&
      typeof payload.exp === 'number' &&
      payload.exp > Math.floor(now / 1000)
    );
  } catch {
    return false;
  }
}

export async function isAdminAuthenticated(): Promise<boolean> {
  try {
    const cookieStore = await cookies();
    return verifyAdminSessionToken(cookieStore.get(ADMIN_SESSION_COOKIE)?.value);
  } catch {
    return false;
  }
}

export async function setAdminSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(ADMIN_SESSION_COOKIE, createAdminSessionToken(), {
    httpOnly: true,
    sameSite: 'lax',
    secure: secureCookie(),
    path: '/',
    maxAge: ADMIN_SESSION_MAX_AGE_SECONDS,
  });
}

export async function clearAdminSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(ADMIN_SESSION_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: secureCookie(),
    path: '/',
    maxAge: 0,
    expires: new Date(0),
  });
}

export async function getAdminStatus(): Promise<{ authenticated: boolean }> {
  return { authenticated: await isAdminAuthenticated() };
}

export const verifyPassword = verifyAdminPassword;
export const createSessionToken = createAdminSessionToken;
export const verifySessionToken = verifyAdminSessionToken;
export const isAuthenticated = isAdminAuthenticated;

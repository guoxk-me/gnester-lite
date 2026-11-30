import { createHash, randomBytes } from 'node:crypto';

export const SESSION_COOKIE_NAME = 'gnester_sid';
export const AUTH_CONTEXT_HEADER = 'x-auth-context';

export function generateOpaqueToken(byteLength = 32): string {
  return randomBytes(byteLength).toString('base64url');
}

export function hashToken(rawToken: string): string {
  return createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

export function parseCookies(
  cookieHeader: string | undefined,
): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = part.slice(0, eqIndex).trim();
    const rawValue = part.slice(eqIndex + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(rawValue);
    } catch {
      result[key] = rawValue;
    }
  }
  return result;
}

export interface SessionCookieOptions {
  readonly secure: boolean;
  readonly maxAgeSeconds?: number;
}

export function formatSessionCookie(
  token: string,
  options: SessionCookieOptions,
): string {
  const segments = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/api',
    'HttpOnly',
    'SameSite=Lax',
  ];
  if (options.secure) segments.push('Secure');
  if (options.maxAgeSeconds !== undefined) {
    segments.push(`Max-Age=${Math.max(0, Math.floor(options.maxAgeSeconds))}`);
  }
  return segments.join('; ');
}

export function formatClearedSessionCookie(secure: boolean): string {
  return formatSessionCookie('', { secure, maxAgeSeconds: 0 });
}

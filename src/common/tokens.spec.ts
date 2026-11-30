import { describe, expect, it } from 'vitest';
import {
  formatClearedSessionCookie,
  formatSessionCookie,
  hashToken,
  parseCookies,
  SESSION_COOKIE_NAME,
} from './tokens.js';

describe('token and cookie helpers', () => {
  it('parses cookies safely and formats HttpOnly SameSite=Lax cookies', () => {
    const cookie = formatSessionCookie('abc-123', {
      secure: true,
      maxAgeSeconds: 3600,
    });
    expect(cookie).toContain(`${SESSION_COOKIE_NAME}=abc-123`);
    expect(cookie).toContain('Path=/api');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Secure');
    expect(cookie).toContain('Max-Age=3600');

    const cleared = formatClearedSessionCookie(false);
    expect(cleared).toContain('Max-Age=0');
    expect(cleared).not.toContain('Secure');

    expect(parseCookies(`foo=bar; ${SESSION_COOKIE_NAME}=tok%2B1`)).toEqual({
      foo: 'bar',
      [SESSION_COOKIE_NAME]: 'tok+1',
    });
  });

  it('hashes opaque tokens deterministically to 64-char sha256 hex', () => {
    const digest = hashToken('raw-session-token');
    expect(digest).toHaveLength(64);
    expect(digest).toBe(hashToken('raw-session-token'));
    expect(digest).not.toBe(hashToken('other-token'));
  });
});

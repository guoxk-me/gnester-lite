import { describe, expect, it } from 'vitest';
import {
  acceptAuthenticatorCode,
  openAuthenticator,
  sealAuthenticator,
} from './account-factor.js';

// AI modified: the six-digit suffix of the RFC 6238 SHA-1 vectors verifies interoperability.
const seed = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
describe('authenticator credentials', () => {
  it.each([
    [59, '287082'],
    [1111111109, '081804'],
    [1234567890, '005924'],
  ] as const)('verifies the RFC vector at %s', (time, code) => {
    const step = Math.floor(time / 30);
    expect(acceptAuthenticatorCode(seed, code, -1, time * 1000)).toBe(step);
    expect(acceptAuthenticatorCode(seed, code, step, time * 1000)).toBeNull();
    expect(
      acceptAuthenticatorCode(seed, code, -1, (time + 60) * 1000),
    ).toBeNull();
  });
  it('authenticates the envelope and its owning account', () => {
    const key = 'a2'.repeat(32);
    const sealed = sealAuthenticator(seed, 'user-a', key);
    expect(openAuthenticator(sealed, 'user-a', key)).toBe(seed);
    expect(sealAuthenticator(seed, 'user-a', key)).not.toEqual(sealed);
    expect(() => openAuthenticator(sealed, 'user-b', key)).toThrow();
    expect(() => sealAuthenticator(seed, 'user-a')).toThrow();
  });
});

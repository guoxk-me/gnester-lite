import { describe, expect, it } from 'vitest';
import {
  generateTemporaryPassword,
  hashPassword,
  validatePasswordPolicy,
  verifyPassword,
} from './password.js';

describe('password helpers', () => {
  it('hashes and verifies passwords with scrypt and timing-safe comparison', async () => {
    const hash = await hashPassword('SecurePass99');
    expect(hash.startsWith('scrypt:')).toBe(true);
    expect(await verifyPassword('SecurePass99', hash)).toBe(true);
    expect(await verifyPassword('WrongPass99', hash)).toBe(false);
    expect(await verifyPassword('SecurePass99', 'invalid-format')).toBe(false);
  });

  it('enforces Q89 B password policy without silent truncation', () => {
    expect(validatePasswordPolicy('short1')).not.toBeNull();
    expect(validatePasswordPolicy('onlyletters')).not.toBeNull();
    expect(validatePasswordPolicy('12345678')).not.toBeNull();
    expect(validatePasswordPolicy('Admin123')).not.toBeNull();
    expect(validatePasswordPolicy(`${'a'.repeat(64)}1`)).not.toBeNull();
    expect(validatePasswordPolicy('MySafePass2026')).toBeNull();
    expect(validatePasswordPolicy('中文密码Ab12')).toBeNull();
  });

  it('generates temporary passwords that satisfy policy', () => {
    const temp = generateTemporaryPassword();
    expect(temp.length).toBe(14);
    expect(validatePasswordPolicy(temp)).toBeNull();
  });
});

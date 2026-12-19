import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);
const KEY_LENGTH = 64;
const SALT_BYTES = 16;

const COMMON_WEAK_PASSWORDS = new Set([
  '12345678',
  '123456789',
  '1234567890',
  'password',
  'password1',
  'password123',
  'qwerty123',
  'abc12345',
  'admin123',
  'admin1234',
  'welcome1',
  'letmein1',
  'iloveyou1',
  '00000000',
  '11111111',
]);

// AI modified: enforce Q89 B password policy (8-64 Unicode chars, letter + digit, common weak list, no silent truncation).
export function validatePasswordPolicy(
  password: string,
  minimumLength = 8,
): string | null {
  // AI modified: the password policy counts Unicode code points.
  const length = Array.from(password).length;
  if (length < minimumLength || length > 64) {
    return `密码长度须为 ${minimumLength} 至 64 个字符`;
  }
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    return '密码必须同时包含字母和数字';
  }
  if (COMMON_WEAK_PASSWORDS.has(password.toLowerCase())) {
    return '密码过于常见，请更换更安全的密码';
  }
  return null;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES).toString('hex');
  const derived = (await scryptAsync(password, salt, KEY_LENGTH)) as Buffer;
  return `scrypt:${salt}:${derived.toString('hex')}`;
}

export async function verifyPassword(
  password: string,
  storedHash: string,
): Promise<boolean> {
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexKey] = parts;
  if (!salt || !hexKey) return false;
  const expected = Buffer.from(hexKey, 'hex');
  if (expected.length !== KEY_LENGTH) return false;
  const actual = (await scryptAsync(password, salt, KEY_LENGTH)) as Buffer;
  return timingSafeEqual(actual, expected);
}

// AI modified: CLI and dashboard password resets share the same expiry policy.
export const TEMP_PASSWORD_TTL_MS = 24 * 60 * 60 * 1000;

const TEMP_ALPHABET =
  'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

export function generateTemporaryPassword(length = 14): string {
  const bytes = randomBytes(length * 2);
  let result = '';
  for (let i = 0; i < bytes.length && result.length < length - 2; i++) {
    result += TEMP_ALPHABET[bytes[i]! % TEMP_ALPHABET.length];
  }
  // Guarantee at least one letter and one digit to satisfy password policy.
  return `${result}A7`;
}

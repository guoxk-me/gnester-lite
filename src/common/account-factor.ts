import {
  createHmac,
  createCipheriv,
  createDecipheriv,
  randomBytes,
  timingSafeEqual,
  createHash,
} from 'node:crypto';
import { AppError } from './app-error.js';
import { ERROR_CODES } from './error-codes.js';

export function recoveryDigest(code: string) {
  return createHash('sha256').update(code.trim().toLowerCase()).digest('hex');
}
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

// AI modified: require a 160-bit Base32 key and accept a six-digit RFC 6238 code once per time step.
export function acceptAuthenticatorCode(
  secret: string,
  code: string,
  lastStep: number,
  now = Date.now(),
): number | null {
  if (!/^[A-Z2-7]{32}$/.test(secret) || !/^\d{6}$/.test(code)) return null;
  const bits = secret
    .split('')
    .map((letter) => alphabet.indexOf(letter).toString(2).padStart(5, '0'))
    .join('');
  const key = Buffer.from(
    Array.from({ length: 20 }, (_, index) =>
      Number.parseInt(bits.slice(index * 8, index * 8 + 8), 2),
    ),
  );
  const step = Math.floor(now / 30000);
  for (const counter of [step, step - 1, step + 1]) {
    if (counter <= lastStep) continue;
    const message = Buffer.alloc(8);
    message.writeBigUInt64BE(BigInt(counter));
    const mac = createHmac('sha1', key).update(message).digest();
    const offset = mac[mac.length - 1]! & 15;
    const digits = ((mac.readUInt32BE(offset) & 0x7fffffff) % 1000000)
      .toString()
      .padStart(6, '0');
    if (timingSafeEqual(Buffer.from(code), Buffer.from(digits))) return counter;
  }
  return null;
}

function encryptionKey(key?: string) {
  if (!key)
    throw new AppError({
      status: 503,
      code: ERROR_CODES.AUTHENTICATOR_UNAVAILABLE,
      message: '认证器服务尚未配置，请联系管理员',
    });
  return Buffer.from(key, 'hex');
}
export function sealAuthenticator(
  secret: string,
  userId: string,
  key?: string,
) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(key), iv);
  cipher.setAAD(Buffer.from(userId));
  const ciphertext = Buffer.concat([
    cipher.update(secret, 'ascii'),
    cipher.final(),
  ]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString(
    'base64',
  );
}
export function openAuthenticator(
  envelope: string,
  userId: string,
  key?: string,
) {
  const bytes = Buffer.from(envelope, 'base64');
  const decipher = createDecipheriv(
    'aes-256-gcm',
    encryptionKey(key),
    bytes.subarray(0, 12),
  );
  decipher.setAAD(Buffer.from(userId));
  decipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([
    decipher.update(bytes.subarray(28)),
    decipher.final(),
  ]).toString('ascii');
}

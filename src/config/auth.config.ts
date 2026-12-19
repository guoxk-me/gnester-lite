import { z } from 'zod';
import { readEnv, type Environment } from './validation.js';

// AI modified: an unset or empty deployment key keeps authenticator enrollment disabled.
const key = z
  .union([z.literal(''), z.string().regex(/^[a-f0-9]{64}$/i)])
  .optional();

export function authConfig(env: Environment) {
  const authenticatorKey = readEnv(env, 'AUTHENTICATOR_KEY', key);
  return Object.freeze(authenticatorKey ? { authenticatorKey } : {});
}

import { z } from 'zod';
import {
  flag,
  integer,
  readEnv,
  type Environment,
  type RuntimeMode,
} from './validation.js';

// AI modified: keep all rate-limit counters within the supported timer range.
const limit = integer(1, 2_147_483_647);
export const rateLimitDefaults = z.strictObject({
  enabled: flag.optional(),
  windowMs: limit.default(60_000),
  loginMax: limit.default(20),
  uploadMax: limit.default(30),
  writeMax: limit.default(120),
});

export function rateLimitConfig(
  env: Environment,
  defaults: z.infer<typeof rateLimitDefaults>,
  mode: RuntimeMode,
) {
  return Object.freeze({
    enabled: readEnv(
      env,
      'RATE_LIMIT_ENABLED',
      flag,
      defaults.enabled ?? mode !== 'test',
    ),
    windowMs: readEnv(env, 'RATE_LIMIT_WINDOW_MS', limit, defaults.windowMs),
    loginMax: readEnv(env, 'RATE_LIMIT_LOGIN_MAX', limit, defaults.loginMax),
    uploadMax: readEnv(env, 'RATE_LIMIT_UPLOAD_MAX', limit, defaults.uploadMax),
    writeMax: readEnv(env, 'RATE_LIMIT_WRITE_MAX', limit, defaults.writeMax),
  });
}

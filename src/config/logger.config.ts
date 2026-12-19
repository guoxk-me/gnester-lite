import { z } from 'zod';
import { readEnv, type Environment, type RuntimeMode } from './validation.js';

const level = z.enum([
  'trace',
  'debug',
  'info',
  'warn',
  'error',
  'fatal',
  'silent',
]);
const format = z.enum(['json', 'pretty']);
export const loggingDefaults = z.strictObject({ level, format }).partial();

export function loggerConfig(
  env: Environment,
  defaults: z.infer<typeof loggingDefaults>,
  mode: RuntimeMode,
) {
  // AI modified: the pretty transport is only installed in development.
  const isDevelopment = mode === 'development';
  return Object.freeze({
    level: readEnv(
      env,
      'LOG_LEVEL',
      level,
      defaults.level ?? (isDevelopment ? 'debug' : 'info'),
      'logging.level',
    ),
    format: readEnv(
      env,
      'LOG_FORMAT',
      format,
      defaults.format ?? (isDevelopment ? 'pretty' : 'json'),
      'logging.format',
    ),
  });
}

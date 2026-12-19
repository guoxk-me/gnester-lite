import { z } from 'zod';
import {
  flag,
  literalText,
  port,
  text,
  readEnv,
  type Environment,
} from './validation.js';

// AI modified: only the environment may supply the database password.
export const databaseDefaults = z
  .strictObject({
    host: literalText,
    port,
    name: literalText,
    username: literalText,
    ssl: flag,
  })
  .partial();

export function databaseConfig(
  env: Environment,
  defaults: z.infer<typeof databaseDefaults>,
) {
  return Object.freeze({
    host: readEnv(env, 'DATABASE_HOST', text, defaults.host),
    port: readEnv(env, 'DATABASE_PORT', port, defaults.port),
    name: readEnv(env, 'DATABASE_NAME', text, defaults.name),
    username: readEnv(env, 'DATABASE_USERNAME', text, defaults.username),
    password: readEnv(env, 'DATABASE_PASSWORD', text),
    ssl: readEnv(env, 'DATABASE_SSL', flag, defaults.ssl),
  });
}

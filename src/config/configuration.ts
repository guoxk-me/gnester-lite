import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import type { ConfigType } from '@nestjs/config';
import { parseDocument, visit } from 'yaml';
import { z } from 'zod';
import { aiConfig, aiDefaults, type AiConfiguration } from './ai.config.js';
import { authConfig } from './auth.config.js';
import { databaseConfig, databaseDefaults } from './database.config.js';
import { extensionsConfig, extensionDefaults } from './extensions.config.js';
import { httpConfig, httpDefaults } from './http.config.js';
import { loggerConfig, loggingDefaults } from './logger.config.js';
import { rateLimitConfig, rateLimitDefaults } from './rate-limit.config.js';
import { schedulerConfig, schedulerDefaults } from './scheduler.config.js';
import { storageConfig, storageDefaults } from './storage.config.js';
import {
  ConfigurationError,
  type Environment,
  type RuntimeMode,
} from './validation.js';

export { ConfigurationError, type RuntimeMode } from './validation.js';
export type DatabaseConfiguration = ConfigType<typeof databaseConfig>;
export type LoggingConfiguration = ConfigType<typeof loggerConfig>;
export type RateLimitConfiguration = ConfigType<typeof rateLimitConfig>;
export type StorageConfiguration = ConfigType<typeof storageConfig>;
export type S3StorageConfiguration = NonNullable<StorageConfiguration['s3']>;
export interface DatabaseEntryConfiguration {
  readonly mode: RuntimeMode;
  readonly logging: LoggingConfiguration;
  readonly database: DatabaseConfiguration;
}
export interface HttpConfiguration extends DatabaseEntryConfiguration {
  readonly ai: AiConfiguration;
  readonly authenticatorKey?: string;
  readonly http: NonNullable<ConfigType<typeof httpConfig>>;
  readonly extensions: ConfigType<typeof extensionsConfig>;
  readonly scheduler: ConfigType<typeof schedulerConfig>;
  readonly rateLimit: RateLimitConfiguration;
  readonly storage: StorageConfiguration;
}
interface ConfigurationInput {
  entry: 'http' | 'database';
  variables?: Environment;
  rootDirectory?: string;
}

// AI modified: validate every YAML section before applying overrides, including unused defaults.
const yamlDefaults = z.strictObject({
  ai: aiDefaults.prefault({}),
  http: httpDefaults.prefault({}),
  database: databaseDefaults.prefault({}),
  logging: loggingDefaults.prefault({}),
  storage: storageDefaults.prefault({}),
  rateLimit: rateLimitDefaults.prefault({}),
  extensions: extensionDefaults.prefault('all'),
  scheduler: schedulerDefaults.prefault({}),
});

function readDefaults(rootDirectory: string) {
  let yamlContent: string;
  try {
    yamlContent = readFileSync(
      resolve(rootDirectory, 'config/default.yaml'),
      'utf8',
    );
  } catch {
    throw new ConfigurationError('config/default.yaml');
  }
  let yaml: unknown;
  try {
    const document = parseDocument(yamlContent, {
      uniqueKeys: true,
      prettyErrors: false,
      strict: true,
    });
    if (document.errors.length || document.warnings.length)
      throw new ConfigurationError('YAML');
    visit(document, {
      Node(_key, node) {
        if (node.tag) throw new ConfigurationError('YAML tags');
      },
    });
    yaml = document.toJS({ maxAliasCount: 0 }) as unknown;
  } catch {
    throw new ConfigurationError('YAML');
  }
  const checked = yamlDefaults.safeParse(yaml);
  if (!checked.success) {
    // Strict object issues point to the owning section. Never print untrusted keys or values.
    throw new ConfigurationError(
      checked.error.issues[0]?.path.join('.') || 'YAML root',
    );
  }
  return checked.data;
}

function readOptionalEnv(rootDirectory: string): Environment {
  try {
    return parseEnv(readFileSync(resolve(rootDirectory, '.env'), 'utf8'));
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT')
      return {};
    throw new ConfigurationError('.env');
  }
}

export function readConfiguration(
  input: ConfigurationInput & { entry: 'http' },
): HttpConfiguration;
export function readConfiguration(
  input: ConfigurationInput & { entry: 'database' },
): DatabaseEntryConfiguration;
export function readConfiguration(
  input: ConfigurationInput,
): HttpConfiguration | DatabaseEntryConfiguration {
  const variables = input.variables ?? process.env;
  // AI modified: determine the mode before loading local overrides and never mutate process.env.
  const mode = variables.NODE_ENV ?? 'development';
  if (mode !== 'development' && mode !== 'production' && mode !== 'test')
    throw new ConfigurationError('NODE_ENV');
  if (mode === 'test' && !input.variables)
    throw new ConfigurationError('explicit test variables');
  const rootDirectory =
    input.rootDirectory ?? fileURLToPath(new URL('../../', import.meta.url));
  const defaults = readDefaults(rootDirectory);
  const local = mode === 'development' ? readOptionalEnv(rootDirectory) : {};
  if (local.NODE_ENV !== undefined && local.NODE_ENV !== mode)
    throw new ConfigurationError('.env NODE_ENV');
  const env = {
    ...local,
    ...Object.fromEntries(
      Object.entries(variables).filter(([, content]) => content !== undefined),
    ),
  };

  const shared: DatabaseEntryConfiguration = {
    mode,
    logging: loggerConfig(env, defaults.logging, mode),
    database: databaseConfig(env, defaults.database),
  };
  const http = httpConfig(env, defaults.http, mode, input.entry);
  const auth = authConfig(env);
  const storage = storageConfig(env, defaults.storage, rootDirectory);
  const scheduler = schedulerConfig(env, defaults.scheduler, mode);
  const rateLimit = rateLimitConfig(env, defaults.rateLimit, mode);
  // AI modified: reject a malformed extension list before a migration can run.
  const extensions = extensionsConfig(env, defaults.extensions);
  if (!http) return Object.freeze(shared);
  return Object.freeze({
    ...shared,
    http,
    ...auth,
    extensions,
    ai: aiConfig(env, defaults.ai, extensions.includes('ai')),
    scheduler,
    rateLimit,
    storage,
  });
}

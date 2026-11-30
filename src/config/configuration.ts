import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { parseDocument, visit } from 'yaml';

export type RuntimeMode = 'development' | 'production' | 'test';
export interface LoggingConfiguration {
  readonly level:
    | 'trace'
    | 'debug'
    | 'info'
    | 'warn'
    | 'error'
    | 'fatal'
    | 'silent';
  readonly format: 'json' | 'pretty';
}
export interface DatabaseConfiguration {
  readonly host: string;
  readonly port: number;
  readonly name: string;
  readonly username: string;
  readonly password: string;
  readonly ssl: boolean;
}
export interface StorageConfiguration {
  readonly driver: 'local';
  readonly localDir: string;
  readonly maxFileSizeBytes: number;
}
export interface HttpConfiguration {
  readonly mode: RuntimeMode;
  readonly logging: LoggingConfiguration;
  readonly http: Readonly<{ host: string; port: number }>;
  readonly database: DatabaseConfiguration;
  readonly storage: StorageConfiguration;
}
export interface DatabaseEntryConfiguration {
  readonly mode: RuntimeMode;
  readonly logging: LoggingConfiguration;
  readonly database: DatabaseConfiguration;
}
interface ConfigurationInput {
  entry: 'http' | 'database';
  variables?: Readonly<Record<string, string | undefined>>;
  rootDirectory?: string;
}

export class ConfigurationError extends Error {
  constructor(readonly field: string) {
    super(`Invalid configuration: ${field}`);
  }
}
function invalid(field: string): never {
  // AI modified: diagnostics name a known field, never its potentially secret contents.
  throw new ConfigurationError(field);
}
function objectFields(
  input: unknown,
  allowed: readonly string[],
  field: string,
): Record<string, unknown> {
  if (typeof input !== 'object' || input === null || Array.isArray(input))
    invalid(field);
  const fields = input as Record<string, unknown>;
  if (Object.keys(fields).some((key) => !allowed.includes(key))) invalid(field);
  return fields;
}
function textField(input: unknown, field: string): string {
  if (typeof input !== 'string' || !input.trim()) invalid(field);
  return input;
}
function portField(input: unknown, field: string): number {
  if (
    typeof input !== 'number' &&
    (typeof input !== 'string' || !/^\d+$/.test(input))
  )
    invalid(field);
  const port = Number(input);
  if (!Number.isInteger(port) || port < 1 || port > 65535) invalid(field);
  return port;
}
function booleanField(input: unknown, field: string): boolean {
  if (input === true || input === 'true') return true;
  if (input === false || input === 'false') return false;
  return invalid(field);
}
// AI modified: logger configuration follows the same strict startup validation as other groups.
function loggingField(input: unknown, field: string): string {
  const allowed =
    field === 'level'
      ? ['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent']
      : ['json', 'pretty'];
  if (typeof input !== 'string' || !allowed.includes(input))
    invalid(`logging.${field}`);
  return input;
}
function readOptionalEnv(path: string): Record<string, string | undefined> {
  try {
    return parseEnv(readFileSync(path, 'utf8'));
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT')
      return {};
    return invalid('.env');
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
  // AI modified: select the source policy before reading .env; never mutate process.env.
  const mode = variables.NODE_ENV ?? 'development';
  if (mode !== 'development' && mode !== 'production' && mode !== 'test')
    invalid('NODE_ENV');
  if (mode === 'test' && !input.variables) invalid('explicit test variables');
  const rootDirectory =
    input.rootDirectory ?? fileURLToPath(new URL('../../', import.meta.url));
  let yamlContent: string;
  try {
    yamlContent = readFileSync(
      resolve(rootDirectory, 'config/default.yaml'),
      'utf8',
    );
  } catch {
    return invalid('config/default.yaml');
  }
  let yaml: unknown;
  try {
    const document = parseDocument(yamlContent, {
      uniqueKeys: true,
      prettyErrors: false,
      strict: true,
    });
    if (document.errors.length || document.warnings.length) invalid('YAML');
    visit(document, {
      Node(_key, node) {
        if (node.tag) invalid('YAML tags');
      },
    });
    yaml = document.toJS({ maxAliasCount: 0 }) as unknown;
  } catch {
    return invalid('YAML');
  }
  const root = objectFields(
    yaml,
    ['http', 'database', 'logging', 'storage'],
    'YAML root',
  );
  const storage = objectFields(
    Object.hasOwn(root, 'storage') ? root.storage : {},
    ['driver', 'localDir', 'maxFileSizeMb'],
    'storage',
  );
  const logging = objectFields(
    Object.hasOwn(root, 'logging') ? root.logging : {},
    ['level', 'format'],
    'logging',
  );
  for (const [key, content] of Object.entries(logging))
    loggingField(content, key);
  const http = objectFields(
    Object.hasOwn(root, 'http') ? root.http : {},
    ['host', 'port'],
    'http',
  );
  // Credentials may only arrive through env, never the committed YAML document.
  const database = objectFields(
    Object.hasOwn(root, 'database') ? root.database : {},
    ['host', 'port', 'name', 'username', 'ssl'],
    'database',
  );
  for (const [key, content] of Object.entries(http)) {
    if (typeof content === 'string' && content.includes('${'))
      invalid(`http.${key}`);
    if (key === 'port') portField(content, `http.${key}`);
    else textField(content, `http.${key}`);
  }
  for (const [key, content] of Object.entries(database)) {
    if (typeof content === 'string' && content.includes('${'))
      invalid(`database.${key}`);
    if (key === 'port') portField(content, `database.${key}`);
    else if (key === 'ssl') booleanField(content, `database.${key}`);
    else textField(content, `database.${key}`);
  }
  const local =
    mode === 'development'
      ? readOptionalEnv(resolve(rootDirectory, '.env'))
      : {};
  if (local.NODE_ENV !== undefined && local.NODE_ENV !== mode)
    invalid('.env NODE_ENV');
  const env = {
    ...local,
    ...Object.fromEntries(
      Object.entries(variables).filter(([, content]) => content !== undefined),
    ),
  };
  // Validate every provided override, including fields not required by this entry.
  for (const key of [
    'HOST',
    'DATABASE_HOST',
    'DATABASE_NAME',
    'DATABASE_USERNAME',
    'DATABASE_PASSWORD',
  ]) {
    if (env[key] !== undefined) textField(env[key], key);
  }
  for (const key of ['PORT', 'DATABASE_PORT']) {
    if (env[key] !== undefined) portField(env[key], key);
  }
  if (env.DATABASE_SSL !== undefined)
    booleanField(env.DATABASE_SSL, 'DATABASE_SSL');
  if (env.LOG_LEVEL !== undefined) loggingField(env.LOG_LEVEL, 'level');
  if (env.LOG_FORMAT !== undefined) loggingField(env.LOG_FORMAT, 'format');
  const rawStorageDriver = env.STORAGE_DRIVER ?? storage.driver ?? 'local';
  if (rawStorageDriver !== 'local') invalid('STORAGE_DRIVER');
  const rawLocalDir = env.STORAGE_LOCAL_DIR ?? storage.localDir ?? 'uploads';
  const localDirText = textField(rawLocalDir, 'STORAGE_LOCAL_DIR');
  const resolvedLocalDir = resolve(rootDirectory, localDirText);
  const rawMaxMb = env.STORAGE_MAX_FILE_SIZE_MB ?? storage.maxFileSizeMb ?? 10;
  const maxMb = Number(rawMaxMb);
  if (!Number.isFinite(maxMb) || maxMb < 1 || maxMb > 100) {
    invalid('STORAGE_MAX_FILE_SIZE_MB');
  }
  const storageConfiguration: StorageConfiguration = Object.freeze({
    driver: 'local',
    localDir: resolvedLocalDir,
    maxFileSizeBytes: Math.floor(maxMb * 1024 * 1024),
  });
  const loggingConfiguration = Object.freeze({
    level: loggingField(
      env.LOG_LEVEL ??
        logging.level ??
        (mode === 'development' ? 'debug' : 'info'),
      'level',
    ) as LoggingConfiguration['level'],
    format: loggingField(
      env.LOG_FORMAT ??
        logging.format ??
        (mode === 'development' ? 'pretty' : 'json'),
      'format',
    ) as LoggingConfiguration['format'],
  });
  const databaseConfiguration: DatabaseConfiguration = Object.freeze({
    host: textField(env.DATABASE_HOST ?? database.host, 'DATABASE_HOST'),
    port: portField(env.DATABASE_PORT ?? database.port, 'DATABASE_PORT'),
    name: textField(env.DATABASE_NAME ?? database.name, 'DATABASE_NAME'),
    username: textField(
      env.DATABASE_USERNAME ?? database.username,
      'DATABASE_USERNAME',
    ),
    password: textField(env.DATABASE_PASSWORD, 'DATABASE_PASSWORD'),
    ssl: booleanField(env.DATABASE_SSL ?? database.ssl, 'DATABASE_SSL'),
  });
  if (input.entry === 'database')
    return Object.freeze({
      mode,
      logging: loggingConfiguration,
      database: databaseConfiguration,
    });
  return Object.freeze({
    mode,
    logging: loggingConfiguration,
    database: databaseConfiguration,
    http: Object.freeze({
      host: textField(env.HOST ?? http.host, 'HOST'),
      port: portField(env.PORT ?? http.port, 'PORT'),
    }),
    storage: storageConfiguration,
  });
}

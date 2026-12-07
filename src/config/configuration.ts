import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { parseDocument, visit } from 'yaml';

export type RuntimeMode = 'development' | 'production' | 'test';
export interface LoggingConfiguration {
  readonly level:
    'trace' | 'debug' | 'info' | 'warn' | 'error' | 'fatal' | 'silent';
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
export interface S3StorageConfiguration {
  readonly bucket: string;
  readonly region: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  readonly endpoint?: string;
  readonly forcePathStyle: boolean;
}
export interface StorageConfiguration {
  readonly driver: 'local' | 's3';
  readonly s3?: S3StorageConfiguration;
  readonly localDir: string;
  readonly maxFileSizeBytes: number;
}
export interface HttpConfiguration {
  readonly authenticatorKey?: string;
  readonly mode: RuntimeMode;
  readonly logging: LoggingConfiguration;
  readonly http: Readonly<{
    host: string;
    port: number;
    trustProxy: boolean | number;
    cookieSecure: boolean;
    shutdownTimeoutMs: number;
  }>;
  readonly scheduler: Readonly<{ enabled: boolean; pollIntervalMs: number }>;
  readonly rateLimit: RateLimitConfiguration;
  readonly database: DatabaseConfiguration;
  readonly storage: StorageConfiguration;
}
export interface RateLimitConfiguration {
  readonly enabled: boolean;
  readonly windowMs: number;
  readonly loginMax: number;
  readonly uploadMax: number;
  readonly writeMax: number;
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
function integerField(
  input: unknown,
  field: string,
  minimum: number,
  maximum: number,
): number {
  if (
    typeof input !== 'number' &&
    (typeof input !== 'string' || !/^\d+$/.test(input))
  )
    invalid(field);
  const integer = Number(input);
  if (!Number.isSafeInteger(integer) || integer < minimum || integer > maximum)
    invalid(field);
  return integer;
}
function portField(input: unknown, field: string): number {
  return integerField(input, field, 1, 65535);
}
function trustProxyField(input: unknown, field: string): number | boolean {
  if (typeof input === 'boolean' || input === 'true' || input === 'false')
    return booleanField(input, field);
  return integerField(input, field, 1, 10);
}
function s3EndpointField(input: unknown, field: string): string {
  const endpoint = textField(input, field);
  if (!URL.canParse(endpoint)) return invalid(field);
  const url = new URL(endpoint);
  if (
    !['https:', 'http:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    return invalid(field);
  return endpoint;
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
    ['http', 'database', 'logging', 'storage', 'rateLimit', 'scheduler'],
    'YAML root',
  );
  const storage = objectFields(
    Object.hasOwn(root, 'storage') ? root.storage : {},
    ['driver', 'localDir', 'maxFileSizeMb', 's3'],
    'storage',
  );
  const s3 = objectFields(
    Object.hasOwn(storage, 's3') ? storage.s3 : {},
    ['bucket', 'region', 'endpoint', 'forcePathStyle'],
    'storage.s3',
  );
  for (const [key, content] of Object.entries(s3)) {
    if (key === 'forcePathStyle')
      booleanField(content, 'storage.s3.forcePathStyle');
    else if (key === 'endpoint')
      s3EndpointField(content, 'storage.s3.endpoint');
    else textField(content, `storage.s3.${key}`);
  }
  if (
    storage.driver !== undefined &&
    storage.driver !== 'local' &&
    storage.driver !== 's3'
  )
    invalid('storage.driver');
  if (storage.localDir !== undefined)
    textField(storage.localDir, 'storage.localDir');
  const schedulerFields = objectFields(
    Object.hasOwn(root, 'scheduler') ? root.scheduler : {},
    ['enabled', 'pollIntervalMs'],
    'scheduler',
  );
  if (schedulerFields.enabled !== undefined)
    booleanField(schedulerFields.enabled, 'scheduler.enabled');
  if (schedulerFields.pollIntervalMs !== undefined)
    integerField(
      schedulerFields.pollIntervalMs,
      'scheduler.pollIntervalMs',
      5000,
      300000,
    );
  const rateLimits = objectFields(
    Object.hasOwn(root, 'rateLimit') ? root.rateLimit : {},
    ['enabled', 'windowMs', 'loginMax', 'uploadMax', 'writeMax'],
    'rateLimit',
  );
  for (const [key, content] of Object.entries(rateLimits)) {
    if (key === 'enabled') booleanField(content, 'rateLimit.enabled');
    else integerField(content, `rateLimit.${key}`, 1, 2147483647);
  }
  const logging = objectFields(
    Object.hasOwn(root, 'logging') ? root.logging : {},
    ['level', 'format'],
    'logging',
  );
  for (const [key, content] of Object.entries(logging))
    loggingField(content, key);
  const http = objectFields(
    Object.hasOwn(root, 'http') ? root.http : {},
    ['host', 'port', 'cookieSecure', 'trustProxy', 'shutdownTimeoutMs'],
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
    else if (key === 'trustProxy') trustProxyField(content, 'http.trustProxy');
    else if (key === 'cookieSecure') booleanField(content, 'http.cookieSecure');
    else if (key === 'shutdownTimeoutMs')
      integerField(content, 'http.shutdownTimeoutMs', 1000, 120000);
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
  if (env.AUTHENTICATOR_KEY && !/^[a-f0-9]{64}$/i.test(env.AUTHENTICATOR_KEY))
    invalid('AUTHENTICATOR_KEY');
  if (env.DATABASE_SSL !== undefined)
    booleanField(env.DATABASE_SSL, 'DATABASE_SSL');
  if (env.LOG_LEVEL !== undefined) loggingField(env.LOG_LEVEL, 'level');
  if (env.LOG_FORMAT !== undefined) loggingField(env.LOG_FORMAT, 'format');
  const rawStorageDriver = env.STORAGE_DRIVER ?? storage.driver ?? 'local';
  if (rawStorageDriver !== 'local' && rawStorageDriver !== 's3')
    invalid('STORAGE_DRIVER');
  const rawLocalDir = env.STORAGE_LOCAL_DIR ?? storage.localDir ?? 'uploads';
  const localDirText = textField(rawLocalDir, 'STORAGE_LOCAL_DIR');
  const resolvedLocalDir = resolve(rootDirectory, localDirText);
  const rawMaxMb = env.STORAGE_MAX_FILE_SIZE_MB ?? storage.maxFileSizeMb ?? 10;
  const maxMb = Number(rawMaxMb);
  if (!Number.isFinite(maxMb) || maxMb < 1 || maxMb > 100) {
    invalid('STORAGE_MAX_FILE_SIZE_MB');
  }
  // AI modified: an optional S3 connection keeps historical objects readable after switching uploads back to local.
  const hasS3 =
    rawStorageDriver === 's3' ||
    Object.keys(s3).length > 0 ||
    [
      'STORAGE_S3_BUCKET',
      'STORAGE_S3_REGION',
      'STORAGE_S3_ENDPOINT',
      'STORAGE_S3_ACCESS_KEY_ID',
      'STORAGE_S3_SECRET_ACCESS_KEY',
      'STORAGE_S3_FORCE_PATH_STYLE',
    ].some((key) => env[key] !== undefined);
  const endpoint = env.STORAGE_S3_ENDPOINT ?? s3.endpoint;
  const s3Connection = hasS3
    ? Object.freeze({
        bucket: textField(
          env.STORAGE_S3_BUCKET ?? s3.bucket,
          'STORAGE_S3_BUCKET',
        ),
        region: textField(
          env.STORAGE_S3_REGION ?? s3.region,
          'STORAGE_S3_REGION',
        ),
        accessKeyId: textField(
          env.STORAGE_S3_ACCESS_KEY_ID,
          'STORAGE_S3_ACCESS_KEY_ID',
        ),
        secretAccessKey: textField(
          env.STORAGE_S3_SECRET_ACCESS_KEY,
          'STORAGE_S3_SECRET_ACCESS_KEY',
        ),
        ...(endpoint !== undefined
          ? { endpoint: s3EndpointField(endpoint, 'STORAGE_S3_ENDPOINT') }
          : {}),
        forcePathStyle: booleanField(
          env.STORAGE_S3_FORCE_PATH_STYLE ?? s3.forcePathStyle ?? false,
          'STORAGE_S3_FORCE_PATH_STYLE',
        ),
      })
    : undefined;
  const storageConfiguration: StorageConfiguration = Object.freeze({
    driver: rawStorageDriver,
    s3: s3Connection,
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
  // AI modified: reject malformed HTTP overrides even for entry points that only open the database.
  const trustProxy = trustProxyField(
    env.TRUST_PROXY ?? http.trustProxy ?? false,
    'TRUST_PROXY',
  );
  const cookieSecure = booleanField(
    env.COOKIE_SECURE ?? http.cookieSecure ?? mode === 'production',
    'COOKIE_SECURE',
  );
  const shutdownTimeoutMs = integerField(
    env.SHUTDOWN_TIMEOUT_MS ?? http.shutdownTimeoutMs ?? 10000,
    'SHUTDOWN_TIMEOUT_MS',
    1000,
    120000,
  );
  const scheduler = Object.freeze({
    enabled: booleanField(
      env.SCHEDULER_ENABLED ?? schedulerFields.enabled ?? mode !== 'test',
      'SCHEDULER_ENABLED',
    ),
    pollIntervalMs: integerField(
      env.SCHEDULER_POLL_INTERVAL_MS ?? schedulerFields.pollIntervalMs ?? 30000,
      'SCHEDULER_POLL_INTERVAL_MS',
      5000,
      300000,
    ),
  });
  const rateLimit = Object.freeze({
    enabled: booleanField(
      env.RATE_LIMIT_ENABLED ?? rateLimits.enabled ?? mode !== 'test',
      'RATE_LIMIT_ENABLED',
    ),
    windowMs: integerField(
      env.RATE_LIMIT_WINDOW_MS ?? rateLimits.windowMs ?? 60000,
      'RATE_LIMIT_WINDOW_MS',
      1,
      2147483647,
    ),
    loginMax: integerField(
      env.RATE_LIMIT_LOGIN_MAX ?? rateLimits.loginMax ?? 20,
      'RATE_LIMIT_LOGIN_MAX',
      1,
      2147483647,
    ),
    uploadMax: integerField(
      env.RATE_LIMIT_UPLOAD_MAX ?? rateLimits.uploadMax ?? 30,
      'RATE_LIMIT_UPLOAD_MAX',
      1,
      2147483647,
    ),
    writeMax: integerField(
      env.RATE_LIMIT_WRITE_MAX ?? rateLimits.writeMax ?? 120,
      'RATE_LIMIT_WRITE_MAX',
      1,
      2147483647,
    ),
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
      trustProxy,
      cookieSecure,
      shutdownTimeoutMs,
      host: textField(env.HOST ?? http.host, 'HOST'),
      port: portField(env.PORT ?? http.port, 'PORT'),
    }),
    ...(env.AUTHENTICATOR_KEY
      ? { authenticatorKey: env.AUTHENTICATOR_KEY }
      : {}),
    scheduler,
    rateLimit,
    storage: storageConfiguration,
  });
}

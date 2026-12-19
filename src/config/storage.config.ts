import { resolve } from 'node:path';
import { z } from 'zod';
import { flag, text, readEnv, type Environment } from './validation.js';

const driver = z.enum(['local', 's3']);
// AI modified: restrict sizes to numeric input before conversion so true cannot mean 1 MiB.
const maxFileSizeMb = z
  .union([z.number(), z.string().transform(Number)])
  .pipe(z.number().min(1).max(100));
const endpoint = text.refine((address) => {
  if (!URL.canParse(address)) return false;
  const url = new URL(address);
  return (
    ['http:', 'https:'].includes(url.protocol) &&
    !url.username &&
    !url.password &&
    !url.search &&
    !url.hash
  );
});

const s3Defaults = z
  .strictObject({
    bucket: text,
    region: text,
    endpoint,
    forcePathStyle: flag,
  })
  .partial();

export const storageDefaults = z.strictObject({
  driver: driver.default('local'),
  localDir: text.default('uploads'),
  maxFileSizeMb: maxFileSizeMb.default(10),
  s3: s3Defaults.optional(),
});

function s3Config(
  env: Environment,
  defaults: z.infer<typeof s3Defaults>,
  isS3: boolean,
) {
  // AI modified: keep the S3 connection for historical objects even when uploads go to disk.
  const hasS3 =
    isS3 ||
    Object.keys(defaults).length > 0 ||
    [
      'STORAGE_S3_BUCKET',
      'STORAGE_S3_REGION',
      'STORAGE_S3_ENDPOINT',
      'STORAGE_S3_FORCE_PATH_STYLE',
      'STORAGE_S3_ACCESS_KEY_ID',
      'STORAGE_S3_SECRET_ACCESS_KEY',
    ].some((key) => env[key] !== undefined);
  if (!hasS3) return;
  const address = readEnv(
    env,
    'STORAGE_S3_ENDPOINT',
    endpoint.optional(),
    defaults.endpoint,
  );
  return Object.freeze({
    bucket: readEnv(env, 'STORAGE_S3_BUCKET', text, defaults.bucket),
    region: readEnv(env, 'STORAGE_S3_REGION', text, defaults.region),
    accessKeyId: readEnv(env, 'STORAGE_S3_ACCESS_KEY_ID', text),
    secretAccessKey: readEnv(env, 'STORAGE_S3_SECRET_ACCESS_KEY', text),
    ...(address !== undefined && { endpoint: address }),
    forcePathStyle: readEnv(
      env,
      'STORAGE_S3_FORCE_PATH_STYLE',
      flag,
      defaults.forcePathStyle ?? false,
    ),
  });
}

export function storageConfig(
  env: Environment,
  defaults: z.infer<typeof storageDefaults>,
  rootDirectory: string,
) {
  const uploadDriver = readEnv(env, 'STORAGE_DRIVER', driver, defaults.driver);
  const localDir = readEnv(env, 'STORAGE_LOCAL_DIR', text, defaults.localDir);
  const maxMb = readEnv(
    env,
    'STORAGE_MAX_FILE_SIZE_MB',
    maxFileSizeMb,
    defaults.maxFileSizeMb,
  );
  return Object.freeze({
    driver: uploadDriver,
    s3: s3Config(env, defaults.s3 ?? {}, uploadDriver === 's3'),
    localDir: resolve(rootDirectory, localDir),
    maxFileSizeBytes: Math.floor(maxMb * 1024 * 1024),
  });
}

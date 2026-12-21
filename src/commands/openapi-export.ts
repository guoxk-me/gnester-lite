import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module.js';
import { readConfiguration } from '../config/configuration.js';
import { LoggingRuntime } from '../logging/logging.js';
import { createOpenApiDocument } from '../openapi/swagger.js';

const { values } = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== '--'),
  options: {
    out: { type: 'string' },
    extensions: { type: 'string' },
    stdout: { type: 'boolean' },
    check: { type: 'boolean' },
  },
});
if (values.out && values.stdout)
  throw new Error('Use either --out or --stdout.');
// AI modified: exporting a subset must not overwrite the default frontend contract by accident.
if (values.extensions !== undefined && !values.out && !values.stdout)
  throw new Error('Specify --out or --stdout when selecting extensions.');
const configuration = readConfiguration({
  entry: 'http',
  variables: {
    NODE_ENV: 'test',
    // AI modified: the offline snapshot documents opt-in routes without live credentials.
    APP_EXTENSIONS: values.extensions ?? 'all,ai',
    AI_API_KEY: 'unused-for-export',
    DATABASE_PASSWORD: 'unused-for-export',
    LOG_FORMAT: 'json',
  },
});
const logging = await LoggingRuntime.start(configuration);
let app: INestApplication | undefined;
try {
  // AI modified: preview mode scans the real module graph without starting providers or opening a database connection.
  app = await NestFactory.create(AppModule.register(configuration, logging), {
    preview: true,
    logger: false,
    abortOnError: false,
  });
  const document = JSON.stringify(createOpenApiDocument(app), null, 2) + '\n';
  // AI modified: compare the same offline serialization used by development Swagger.
  if (values.check) {
    if (document !== (await readFile(values.out ?? 'openapi.json', 'utf8')))
      throw new Error(
        'OpenAPI snapshot is stale. Run pnpm run openapi:export.',
      );
  } else if (values.stdout) process.stdout.write(document);
  else await writeFile(values.out ?? 'openapi.json', document);
} finally {
  // AI modified: also release the logger if preview creation or closure fails.
  try {
    await app?.close();
  } finally {
    await logging.close();
  }
}

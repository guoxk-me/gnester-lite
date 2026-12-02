import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module.js';
import { readConfiguration } from '../config/configuration.js';
import { LoggingRuntime } from '../logging/logging.js';
import { createOpenApiDocument } from '../openapi/swagger.js';

const { values } = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== '--'),
  options: {
    out: { type: 'string' },
    stdout: { type: 'boolean' },
    check: { type: 'boolean' },
  },
});
if (values.out && values.stdout)
  throw new Error('Use either --out or --stdout.');
const configuration = readConfiguration({
  entry: 'http',
  variables: {
    NODE_ENV: 'test',
    DATABASE_PASSWORD: 'unused-for-export',
    LOG_FORMAT: 'json',
  },
});
const logging = new LoggingRuntime(configuration);
// AI modified: preview mode scans the real module graph without starting providers or opening a database connection.
const app = await NestFactory.create(
  AppModule.register(configuration, logging),
  {
    preview: true,
    logger: false,
    abortOnError: false,
  },
);
try {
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
  await app.close();
  await logging.close();
}

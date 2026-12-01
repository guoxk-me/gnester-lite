import { registerImportBodyLimit } from './common/import-body-limit.js';
import { setupSwagger } from './openapi/swagger.js';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { pino } from 'pino';
import { AppModule } from './app.module.js';
import {
  ConfigurationError,
  readConfiguration,
} from './config/configuration.js';
import { LoggingRuntime, loggingOptions } from './logging/logging.js';
import { registerRequestLogging } from './logging/request-logging.middleware.js';

let app: NestExpressApplication | undefined;
let logging: LoggingRuntime | undefined;
let isStopping = false;
let shutdownExitCode = 0;
function startupFailure(error: unknown): void {
  const fallback = pino(
    loggingOptions({ level: 'info', format: 'json' }, 'production'),
    pino.destination({ dest: 2, sync: true }),
  );
  fallback.error(
    {
      event: 'startup_failed',
      err:
        error instanceof Error
          ? {
              name: error.constructor.name,
              stack: error.stack,
              message:
                error instanceof ConfigurationError
                  ? error.message
                  : 'Startup initialization failed',
            }
          : { name: 'Error', message: 'Startup initialization failed' },
      ...(error instanceof ConfigurationError
        ? { configurationField: error.field }
        : {}),
    },
    'Application startup failed',
  );
}
async function stop(exitCode: number, signal: string): Promise<void> {
  if (exitCode !== 0) shutdownExitCode = 1;
  if (isStopping) return;
  isStopping = true;
  try {
    logging?.root.info(
      { event: 'shutdown_started', signal },
      'Application shutdown started',
    );
    await app?.close();
    logging?.root.info(
      { event: 'shutdown_completed', signal },
      'Application shutdown completed',
    );
    await logging?.close();
  } catch (error) {
    startupFailure(error);
    shutdownExitCode = 1;
  }
  // AI modified: exit only after Nest cleanup and Pino/pretty flush, including the final lifecycle record.
  process.exit(shutdownExitCode);
}
try {
  const configuration = readConfiguration({ entry: 'http' });
  logging = new LoggingRuntime(configuration);
  await logging.ready();
  // Unhandled failures outside HTTP must use the same protected output and graceful close path.
  process.once('uncaughtException', (error) => {
    logging!.root.fatal(
      { event: 'uncaught_exception', err: error },
      'Uncaught process exception',
    );
    void stop(1, 'uncaughtException');
  });
  process.once('unhandledRejection', (error: unknown) => {
    logging!.root.fatal(
      { event: 'unhandled_rejection', err: error },
      'Unhandled promise rejection',
    );
    void stop(1, 'unhandledRejection');
  });
  app = await NestFactory.create<NestExpressApplication>(
    AppModule.register(configuration, logging),
    {
      logger: logging.logger,
      abortOnError: false,
    },
  );
  registerRequestLogging(app);
  registerImportBodyLimit(app);
  setupSwagger(app, configuration.mode);
  process.once('SIGTERM', () => {
    void stop(0, 'SIGTERM');
  });
  process.once('SIGINT', () => {
    void stop(0, 'SIGINT');
  });
  await app.listen(configuration.http.port, configuration.http.host);
  logging.root.info({ event: 'http_listening' }, 'HTTP server listening');
} catch (error) {
  if (logging)
    logging.root.error(
      { event: 'startup_failed', err: error },
      'Application startup failed',
    );
  else startupFailure(error);
  await app?.close().catch(startupFailure);
  await logging?.close().catch(startupFailure);
  process.exitCode = 1;
}

import { createWriteRateLimiter } from './common/rate-limit.middleware.js';
import { securityHeaders } from './common/security-headers.middleware.js';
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
let shutdownTimeoutMs = 10000;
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
  // AI modified: bound socket draining and log flushing, including blocked lifecycle hooks.
  const deadline = setTimeout(() => {
    process.stderr.write(
      JSON.stringify({ event: 'shutdown_timeout', signal, shutdownTimeoutMs }) +
        '\n',
    );
    process.exit(1);
  }, shutdownTimeoutMs).unref();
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
  clearTimeout(deadline);
  process.exit(shutdownExitCode);
}
try {
  const configuration = readConfiguration({ entry: 'http' });
  shutdownTimeoutMs = configuration.http.shutdownTimeoutMs;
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
  app.disable('x-powered-by');
  app.set('trust proxy', configuration.http.trustProxy);
  registerRequestLogging(app);
  app.use(securityHeaders);
  if (configuration.rateLimit.enabled) {
    const limiter = createWriteRateLimiter(configuration.rateLimit);
    app.use(limiter.handle);
    app.getHttpServer().once('close', limiter.close);
  }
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

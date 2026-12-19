import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { setupHttp } from './bootstrap/http.js';
import { ApplicationLifecycle } from './bootstrap/lifecycle.js';
import { readConfiguration } from './config/configuration.js';
import { LoggingRuntime, reportBootstrapError } from './logging/logging.js';
import { setupSwagger } from './openapi/swagger.js';

async function bootstrap(): Promise<void> {
  const configuration = readConfiguration({ entry: 'http' });
  const logging = await LoggingRuntime.start(configuration);
  const { host, port, shutdownTimeoutMs } = configuration.http;
  const lifecycle = new ApplicationLifecycle(logging, shutdownTimeoutMs);
  try {
    // AI modified: keep startup failures in the same protected logging and cleanup path.
    const app = await NestFactory.create<NestExpressApplication>(
      AppModule.register(configuration, logging),
      { logger: logging.logger, abortOnError: false },
    );
    lifecycle.attach(app);
    setupHttp(app, configuration);
    setupSwagger(app, configuration.mode);
    await app.listen(port, host);
    logging.root.info({ event: 'http_listening' }, 'HTTP server listening');
  } catch (error) {
    await lifecycle.startupFailed(error);
  }
}

await bootstrap().catch((error: unknown) => {
  reportBootstrapError(error, 'startup_failed');
  process.exitCode = 1;
});

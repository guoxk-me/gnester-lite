import type { INestApplication } from '@nestjs/common';
import {
  reportBootstrapError,
  type LoggingRuntime,
} from '../logging/logging.js';

// AI modified: one signal owner keeps Nest shutdown hooks and the final Pino flush under the same deadline.
export class ApplicationLifecycle {
  private app?: INestApplication;
  private isStopping = false;
  private exitCode = 0;

  constructor(
    private readonly logging: LoggingRuntime,
    private readonly shutdownTimeoutMs: number,
  ) {
    process.once('uncaughtException', (error) => {
      logging.root.fatal(
        { event: 'uncaught_exception', err: error },
        'Uncaught process exception',
      );
      void this.stop('uncaughtException', 1);
    });
    process.once('unhandledRejection', (error: unknown) => {
      logging.root.fatal(
        { event: 'unhandled_rejection', err: error },
        'Unhandled promise rejection',
      );
      void this.stop('unhandledRejection', 1);
    });
  }

  attach(app: INestApplication): void {
    this.app = app;
    process.once('SIGTERM', () => void this.stop('SIGTERM', 0));
    process.once('SIGINT', () => void this.stop('SIGINT', 0));
  }

  async startupFailed(error: unknown): Promise<void> {
    this.logging.root.error(
      { event: 'startup_failed', err: error },
      'Application startup failed',
    );
    await this.stop('startup_failed', 1);
  }

  private async stop(signal: string, exitCode: 0 | 1): Promise<void> {
    if (exitCode !== 0) this.exitCode = 1;
    if (this.isStopping) return;
    this.isStopping = true;
    const { logging, shutdownTimeoutMs } = this;
    const deadline = setTimeout(() => {
      process.stderr.write(
        JSON.stringify({
          event: 'shutdown_timeout',
          signal,
          shutdownTimeoutMs,
        }) + '\n',
      );
      process.exit(1);
    }, shutdownTimeoutMs);
    try {
      logging.root.info(
        { event: 'shutdown_started', signal },
        'Application shutdown started',
      );
      await this.app?.close();
      logging.root.info(
        { event: 'shutdown_completed', signal },
        'Application shutdown completed',
      );
    } catch (error) {
      logging.root.error(
        { event: 'shutdown_failed', err: error },
        'Application shutdown failed',
      );
      this.exitCode = 1;
    }
    // AI modified: a failing Nest hook must not skip flushing the diagnostic that explains it.
    try {
      await logging.close();
    } catch (error) {
      reportBootstrapError(error, 'shutdown_failed');
      this.exitCode = 1;
    }
    clearTimeout(deadline);
    process.exit(this.exitCode);
  }
}

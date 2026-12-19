import { once } from 'node:events';
import { format } from 'node:util';
import pino, { type DestinationStream, type Logger as Pino } from 'pino';
import { Logger, PinoLogger, type Params } from 'nestjs-pino';
import {
  ConfigurationError,
  type HttpConfiguration,
  type LoggingConfiguration,
  type RuntimeMode,
} from '../config/configuration.js';
import { logProtection } from './log-protection.js';

export function loggingOptions(
  configuration: LoggingConfiguration,
  mode: RuntimeMode,
  secrets: readonly string[] = [],
): pino.LoggerOptions {
  const { protectText, protectError, protectFields } = logProtection(secrets);
  return {
    level: configuration.level,
    base: { service: 'gnester-lite', environment: mode, pid: process.pid },
    timestamp: () => `,"timestamp":"${new Date().toISOString()}"`,
    messageKey: 'message',
    formatters: {
      level: (level) => ({ level }),
      log: (fields) => protectFields(fields) as Record<string, unknown>,
    },
    serializers: { err: protectError, error: protectError },
    // Interpolation must be cleaned after formatting; otherwise a secret can arrive in a later argument.
    hooks: {
      logMethod(argumentsList, method) {
        const [first, ...rest] = argumentsList as unknown[];
        if (typeof first === 'string')
          method.call(
            this,
            protectText(
              format(first, ...rest.map((entry) => protectFields(entry))),
            ),
          );
        else {
          const fields =
            first instanceof Error
              ? { err: protectError(first) }
              : protectFields(first);
          const message = rest.length
            ? protectText(format(...rest.map((entry) => protectFields(entry))))
            : undefined;
          method.call(this, fields as object, message);
        }
      },
    },
  };
}

// AI modified: report failures synchronously even when configuration or the log transport could not start.
export function reportBootstrapError(
  error: unknown,
  event: 'startup_failed' | 'shutdown_failed',
): void {
  const fallback = pino(
    loggingOptions({ level: 'info', format: 'json' }, 'production'),
    pino.destination({ dest: 2, sync: true }),
  );
  fallback.error(
    {
      event,
      err: {
        name: error instanceof Error ? error.constructor.name : 'Error',
        stack: error instanceof Error ? error.stack : undefined,
        message:
          error instanceof ConfigurationError
            ? error.message
            : 'Application lifecycle failure',
      },
      configurationField:
        error instanceof ConfigurationError ? error.field : undefined,
    },
    event === 'startup_failed'
      ? 'Application startup failed'
      : 'Application shutdown failed',
  );
}

export class LoggingRuntime {
  // AI modified: prepare the shared logger before Nest starts constructing providers.
  static async start(
    configuration: HttpConfiguration,
  ): Promise<LoggingRuntime> {
    const logging = new LoggingRuntime(configuration);
    try {
      await logging.ready();
      return logging;
    } catch (error) {
      await logging
        .close()
        .catch((failure: unknown) =>
          reportBootstrapError(failure, 'shutdown_failed'),
        );
      throw error;
    }
  }

  readonly params: Params;
  readonly logger: Logger;
  readonly root: Pino;
  private readonly transport: ReturnType<typeof pino.transport> | undefined;
  private readonly readiness: Promise<void>;
  private isClosed = false;

  constructor(
    configuration: HttpConfiguration,
    destination?: DestinationStream,
  ) {
    const options = loggingOptions(configuration.logging, configuration.mode, [
      configuration.database.password,
      ...(configuration.authenticatorKey
        ? [configuration.authenticatorKey]
        : []),
      // AI modified: SDK errors and diagnostics pass through the same redaction as database errors.
      ...(configuration.storage.s3
        ? [
            configuration.storage.s3.accessKeyId,
            configuration.storage.s3.secretAccessKey,
          ]
        : []),
    ]);
    if (!destination && configuration.logging.format === 'pretty') {
      this.transport = pino.transport({
        target: 'pino-pretty',
        options: {
          colorize: false,
          messageKey: 'message',
          timestampKey: 'timestamp',
          translateTime: 'SYS:standard',
        },
      });
      this.readiness = once(this.transport, 'ready').then(() => undefined);
      // Attach rejection handling immediately, even if Nest construction fails before ready() is awaited.
      void this.readiness.catch(() => undefined);
    } else this.readiness = Promise.resolve();
    const stream =
      destination ??
      this.transport ??
      pino.destination({ dest: 1, sync: false, minLength: 0 });
    // AI modified: construct the shared root before DI so startup errors never fall back to raw framework output.
    this.params = { pinoHttp: [options, stream], forRoutes: [] };
    const contextLogger = new PinoLogger(this.params);
    this.root = contextLogger.logger;
    this.logger = new Logger(contextLogger, this.params);
  }
  async ready(): Promise<void> {
    await this.readiness;
  }
  async close(): Promise<void> {
    if (this.isClosed) return;
    this.isClosed = true;
    await new Promise<void>((resolve, reject) =>
      this.root.flush((error) => (error ? reject(error) : resolve())),
    );
    if (this.transport) {
      const closed = once(this.transport, 'close');
      this.transport.end();
      await closed;
    }
  }
}

import { Global, Module, type DynamicModule } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import { LoggingRuntime } from './logging.js';
import { RequestLoggingMiddleware } from './request-logging.middleware.js';

// AI modified: the HTTP root owns the global filter so logging can focus on request context.
@Global()
@Module({
  providers: [RequestLoggingMiddleware],
  exports: [RequestLoggingMiddleware, LoggerModule],
})
export class LoggingModule {
  static register(runtime: LoggingRuntime): DynamicModule {
    return {
      module: LoggingModule,
      // Request registration is explicit and early; the library provides the shared root and context-aware API.
      imports: [LoggerModule.forRoot(runtime.params)],
    };
  }
}

import { Global, Module, type DynamicModule } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { LoggerModule } from 'nestjs-pino';
import { LoggingRuntime } from './logging.js';
import { RequestLoggingMiddleware } from './request-logging.middleware.js';
import { HttpErrorFilter } from './http-error.filter.js';

@Global()
@Module({})
export class LoggingModule {
  static register(runtime: LoggingRuntime): DynamicModule {
    return {
      module: LoggingModule,
      // Request registration is explicit and early; the library provides the shared root and context-aware API.
      imports: [LoggerModule.forRoot(runtime.params)],
      providers: [
        RequestLoggingMiddleware,
        { provide: APP_FILTER, useClass: HttpErrorFilter },
      ],
      exports: [RequestLoggingMiddleware, LoggerModule],
    };
  }
}

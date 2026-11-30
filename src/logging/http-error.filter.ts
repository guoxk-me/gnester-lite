import {
  Catch,
  HttpException,
  Inject,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import type { Response } from 'express';
import { PinoLogger } from 'nestjs-pino';
import { AppError } from '../common/app-error.js';
import {
  requestIdKey,
  type CorrelatedRequest,
} from './request-logging.middleware.js';

@Catch()
export class HttpErrorFilter implements ExceptionFilter {
  constructor(@Inject(PinoLogger) private readonly logger: PinoLogger) {
    this.logger.setContext(HttpErrorFilter.name);
  }
  catch(exception: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();
    const response = context.getResponse<Response>();
    const requestId = context.getRequest<CorrelatedRequest>()[requestIdKey];
    const status = this.httpStatus(exception);
    // AI modified: framework error bodies can echo URLs and exception messages containing secrets.
    if (status >= 500)
      this.logger.error(
        { event: 'http_error', requestId, err: exception },
        'HTTP handler failed',
      );
    if (!response.headersSent) {
      if (exception instanceof AppError && status < 500) {
        response.status(status).json({
          statusCode: status,
          code: exception.code,
          message: exception.safeMessage,
          ...(exception.fieldErrors
            ? { fieldErrors: exception.fieldErrors }
            : {}),
          requestId,
        });
      } else {
        response.status(status).json({ statusCode: status, requestId });
      }
    }
  }

  private httpStatus(exception: unknown): number {
    if (exception instanceof HttpException) return exception.getStatus();
    // AI modified: preserve Express http-errors statuses without exposing their messages or bodies.
    if (
      typeof exception !== 'object' ||
      exception === null ||
      !('statusCode' in exception)
    )
      return 500;
    const status = exception.statusCode;
    if (
      typeof status !== 'number' ||
      !Number.isInteger(status) ||
      status < 400 ||
      status > 599
    )
      return 500;
    if (exception instanceof Error) {
      return 'status' in exception &&
        exception.status === status &&
        'expose' in exception &&
        typeof exception.expose === 'boolean'
        ? status
        : 500;
    }
    return 'message' in exception &&
      typeof exception.message === 'string' &&
      exception.message.length > 0
      ? status
      : 500;
  }
}

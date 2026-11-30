import { randomUUID } from 'node:crypto';
import {
  Inject,
  Injectable,
  type INestApplication,
  type NestMiddleware,
} from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { pinoHttp } from 'pino-http';
import { PinoLogger } from 'nestjs-pino';

export const requestIdKey: unique symbol = Symbol('requestId');
export interface CorrelatedRequest extends Request {
  [requestIdKey]?: string;
}
function requestSummary(
  request: Request,
  response: Response,
  duration: number,
) {
  const route: unknown = (request.route as { path?: unknown } | undefined)
    ?.path;
  return {
    event: 'http_request',
    method: [
      'GET',
      'POST',
      'PUT',
      'PATCH',
      'DELETE',
      'HEAD',
      'OPTIONS',
    ].includes(request.method)
      ? request.method
      : 'OTHER',
    route: typeof route === 'string' ? route : '<unmatched>',
    status: response.writableFinished ? response.statusCode : 499,
    durationMs: Math.round(duration),
  };
}
@Injectable()
export class RequestLoggingMiddleware implements NestMiddleware {
  private readonly middleware;
  constructor(@Inject(PinoLogger) private readonly logger: PinoLogger) {
    this.middleware = pinoHttp<Request, Response>({
      logger: logger.logger,
      genReqId(request: CorrelatedRequest, response) {
        const requestId = randomUUID();
        request[requestIdKey] = requestId;
        response.setHeader('X-Request-Id', requestId);
        return requestId;
      },
      quietReqLogger: true,
      quietResLogger: true,
      customAttributeKeys: { reqId: 'requestId' },
      wrapSerializers: false,
      serializers: { req: () => undefined, res: () => undefined },
      customLogLevel(request, response, error) {
        const route: unknown = (request.route as { path?: unknown } | undefined)
          ?.path;
        if (
          ['GET', 'HEAD'].includes(request.method) &&
          ['/health/live', '/health/ready'].includes(String(route)) &&
          response.writableFinished &&
          response.statusCode >= 200 &&
          response.statusCode < 300 &&
          !error &&
          !response.err
        )
          return 'silent';
        return !response.writableFinished || response.statusCode >= 500
          ? 'warn'
          : 'info';
      },
      customSuccessObject: (
        request,
        response,
        fields: { responseTime: number },
      ) => requestSummary(request, response, fields.responseTime),
      customErrorObject: (
        request,
        response,
        _error,
        fields: { responseTime: number },
      ) => requestSummary(request, response, fields.responseTime),
      customSuccessMessage: () => 'HTTP request completed',
      customErrorMessage: () => 'HTTP request failed',
    });
  }
  use(
    request: CorrelatedRequest,
    response: Response,
    next: NextFunction,
  ): void {
    // AI modified: mount before body parsers and use the public PinoLogger context API, with no second HTTP logger.
    this.middleware(request, response, () =>
      this.logger.runInContext(next, {
        bindings: { requestId: request[requestIdKey] },
      }),
    );
  }
}
export function registerRequestLogging(app: INestApplication): void {
  const middleware = app.get(RequestLoggingMiddleware);
  app.use(middleware.use.bind(middleware));
}

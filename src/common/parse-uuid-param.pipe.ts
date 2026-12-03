import { Injectable, ParseUUIDPipe } from '@nestjs/common';
import { AppError } from './app-error.js';
import { ERROR_CODES } from './error-codes.js';

@Injectable()
export class ParseUuidParamPipe extends ParseUUIDPipe {
  constructor() {
    super({
      exceptionFactory: () =>
        new AppError({
          status: 400,
          code: ERROR_CODES.VALIDATION_FAILED,
          message: '无效的资源标识',
        }),
    });
  }
}

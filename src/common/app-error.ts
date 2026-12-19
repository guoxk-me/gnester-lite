import { ERROR_CODES, type ErrorCode } from './error-codes.js';
import { HttpException } from '@nestjs/common';

export interface AppErrorOptions {
  readonly status: number;
  readonly code: ErrorCode;
  readonly message: string;
  readonly fieldErrors?: Readonly<Record<string, string>>;
}

// AI modified: explicit business HTTP errors carry safe client codes and optional fieldErrors without leaking internals.
export class AppError extends HttpException {
  readonly code: ErrorCode;
  readonly safeMessage: string;
  readonly fieldErrors?: Readonly<Record<string, string>>;

  // AI modified: validation failures share a status and code. Domain conflicts keep their own status.
  static validation(
    message: string,
    fieldErrors?: AppErrorOptions['fieldErrors'],
  ) {
    return new AppError({
      status: 400,
      code: ERROR_CODES.VALIDATION_FAILED,
      message,
      fieldErrors:
        fieldErrors && Object.keys(fieldErrors).length
          ? fieldErrors
          : undefined,
    });
  }

  constructor(options: AppErrorOptions) {
    super(
      {
        code: options.code,
        message: options.message,
        ...(options.fieldErrors ? { fieldErrors: options.fieldErrors } : {}),
      },
      options.status,
    );
    this.code = options.code;
    this.safeMessage = options.message;
    this.fieldErrors = options.fieldErrors;
  }
}

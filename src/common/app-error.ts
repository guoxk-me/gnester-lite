import type { ErrorCode } from './error-codes.js';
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

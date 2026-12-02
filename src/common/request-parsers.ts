import { AppError } from './app-error.js';
import { ERROR_CODES } from './error-codes.js';

// AI modified: keep each endpoint's default and upper bound when sharing pagination.
export function parsePositiveInt(
  raw: string | undefined,
  fallback: number,
  max: number,
  safeInteger = false,
) {
  const number = Number(raw);
  if (
    !(safeInteger ? Number.isSafeInteger(number) : Number.isInteger(number)) ||
    number < 1
  )
    return fallback;
  return Math.min(number, max);
}
export function parsePagination(
  query: { page?: string; pageSize?: string },
  {
    defaultPageSize = 20,
    maxPageSize = 100,
    maxPage = 10_000,
    safeInteger = false,
  } = {},
) {
  return {
    page: parsePositiveInt(query.page, 1, maxPage, safeInteger),
    pageSize: parsePositiveInt(
      query.pageSize,
      defaultPageSize,
      maxPageSize,
      safeInteger,
    ),
  };
}
export function parseBooleanFlag(raw: unknown) {
  return raw === 'true' || raw === '1';
}
export function parseOptionalText(raw?: string) {
  return raw?.trim() || undefined;
}
export function parseStringArray(raw: unknown): string[] {
  return Array.isArray(raw)
    ? raw
        .filter((entry): entry is string => typeof entry === 'string')
        .map((entry) => entry.trim())
        .filter(Boolean)
    : [];
}
export function asRecord(body: unknown): Record<string, unknown> {
  return body !== null && typeof body === 'object'
    ? (body as Record<string, unknown>)
    : {};
}
export class FieldValidator {
  readonly errors: Record<string, string> = {};
  assertValid(message: string) {
    if (Object.keys(this.errors).length)
      throw new AppError({
        status: 400,
        code: ERROR_CODES.VALIDATION_FAILED,
        message,
        fieldErrors: this.errors,
      });
  }
}

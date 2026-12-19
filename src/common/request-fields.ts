import { z } from 'zod';
import {
  isUuid,
  parseNullableId,
  parseSortOrder,
  parseOptionalText,
  parseBooleanFlag,
  parsePagination,
} from './request-parsers.js';

// AI modified: keep identical field defaults shared while each controller owns its request schemas.
const CODE_PATTERN = /^[a-z][a-z0-9_-]{1,63}$/;

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const rawText = z.preprocess(
  (value) => (typeof value === 'string' ? value : ''),
  z.string(),
);

export const trimmedString = (max: number, message: string) =>
  z.preprocess(
    (value) => (typeof value === 'string' ? value.trim() : ''),
    z.string().min(1, message).max(max, message),
  );

export const optionalTrimmedText = rawText.transform((text) => text.trim());

export const codeField = (message: string) =>
  optionalTrimmedText.pipe(z.string().regex(CODE_PATTERN, message));

export const enabledFlag = z.preprocess(
  (value) => (typeof value === 'boolean' ? value : true),
  z.boolean(),
);

// AI modified: reject malformed UUIDs before PostgreSQL casts or silently clearing a reference.
export const uuidField = z
  .string({ error: '请选择有效的记录' })
  .trim()
  .refine(isUuid, '标识符格式无效');
export const nullableIdField = z.preprocess(
  (raw) =>
    typeof raw === 'string' || raw === undefined ? parseNullableId(raw) : raw,
  uuidField.nullable(),
);

export const sortOrderField = z.preprocess(parseSortOrder, z.number());

// AI modified: only declared scalar filters reach services. Repeated keys cannot be trimmed as strings.
export const queryText = z.string({ error: '请只提供一个筛选值' }).optional();
export const optionalFilter = queryText.transform(parseOptionalText);
export const optionalIdFilter = optionalFilter.pipe(uuidField.optional());
export const enabledOnlyFilter = queryText.transform(parseBooleanFlag);

export function paginationSchema(
  options?: Parameters<typeof parsePagination>[1],
) {
  return (
    z
      .object({ page: queryText, pageSize: queryText })
      .transform((query) => parsePagination(query, options))
      // AI modified: preserve endpoint limits while checking uncapped pagination offsets.
      .refine(
        ({ page, pageSize }) =>
          Number.isSafeInteger(page) &&
          Number.isSafeInteger((page - 1) * pageSize),
        {
          path: ['page'],
          message: '页码超出有效范围',
        },
      )
  );
}

export const keywordPageSchema = paginationSchema().and(
  z.object({ keyword: queryText }),
);
export type KeywordPage = z.infer<typeof keywordPageSchema>;

import { describe, it, expect } from 'vitest';
import {
  asRecord,
  escapeLikePattern,
  FieldValidator,
  isUuid,
  parseNullableId,
  parsePagination,
  parseBooleanFlag,
  parseOptionalText,
  parseSortOrder,
  parseStringArray,
} from './request-parsers.js';

describe('request parameters', () => {
  it.each(['', '-1', '0', '1.5', 'text'])(
    'defaults an invalid page %j',
    (page) => {
      expect(parsePagination({ page, pageSize: page })).toEqual({
        page: 1,
        pageSize: 20,
      });
    },
  );
  it('preserves endpoint-specific defaults and limits', () => {
    expect(parsePagination({ page: '10001', pageSize: '101' })).toEqual({
      page: 10000,
      pageSize: 100,
    });
    expect(
      parsePagination(
        { page: '10001' },
        { maxPage: Infinity, defaultPageSize: 50 },
      ),
    ).toEqual({ page: 10001, pageSize: 50 });
    expect(parsePagination({ page: '1e20' }, { safeInteger: true }).page).toBe(
      1,
    );
  });
  it('reads flags, optional text and lists from transport values', () => {
    expect(
      ['true', '1', 'false', '0', undefined].map(parseBooleanFlag),
    ).toEqual([true, true, false, false, false]);
    expect(parseOptionalText('   ')).toBeUndefined();
    expect(parseOptionalText(' abc ')).toBe('abc');
    expect(parseStringArray([1, ' a ', ''])).toEqual(['a']);
    expect(parseStringArray(null)).toEqual([]);
    expect(asRecord(null)).toEqual({});
    expect(asRecord('body')).toEqual({});
    expect(asRecord({ enabled: false })).toEqual({ enabled: false });
    expect(escapeLikePattern('100%_a\\b')).toBe('100\\%\\_a\\\\b');
    expect(isUuid('550e8400-e29b-41d4-a716-446655440000')).toBe(true);
    expect(isUuid('not-a-uuid')).toBe(false);
    expect(parseNullableId('  abc  ')).toBe('abc');
    expect(parseNullableId('')).toBeNull();
    expect(parseNullableId(null)).toBeNull();
    expect(parseSortOrder('42.9')).toBe(42);
    expect(parseSortOrder(99999)).toBe(9999);
    expect(parseSortOrder('nan')).toBe(0);
  });
  it('includes every invalid field in the original error envelope', () => {
    const fields = new FieldValidator();
    fields.assertValid('message');
    fields.errors.name = 'required';
    fields.errors.email = 'invalid';
    expect(() => fields.assertValid('message')).toThrow(
      expect.objectContaining({
        code: 'VALIDATION_FAILED',
        fieldErrors: { name: 'required', email: 'invalid' },
      }),
    );
  });
});

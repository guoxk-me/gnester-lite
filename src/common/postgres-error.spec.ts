import { QueryFailedError } from 'typeorm';
import { isPostgresError } from './postgres-error.js';

describe('PostgreSQL error handling', () => {
  it('recognizes a driver error with and without the TypeORM wrapper', () => {
    const cause = Object.assign(new Error('duplicate'), {
      code: '23505',
      constraint: 'UQ_roles_code',
    });
    for (const error of [cause, new QueryFailedError('INSERT', [], cause)]) {
      expect(isPostgresError(error, 'uniqueViolation', 'UQ_roles_code')).toBe(
        true,
      );
      expect(isPostgresError(error, 'uniqueViolation', 'UQ_roles_name')).toBe(
        false,
      );
      expect(isPostgresError(error, 'foreignKeyViolation')).toBe(false);
    }
  });

  it('does not infer a constraint from an error message or query', () => {
    expect(isPostgresError({ code: '57014' }, 'queryCanceled')).toBe(true);
    expect(isPostgresError({ code: '23503' }, 'foreignKeyViolation')).toBe(
      true,
    );
    expect(
      isPostgresError({ code: '23505' }, 'uniqueViolation', 'UQ_roles_name'),
    ).toBe(false);
    for (const error of [
      null,
      '23505',
      new Error('23505'),
      { query: '23505' },
    ]) {
      expect(isPostgresError(error, 'uniqueViolation')).toBe(false);
    }
  });
});

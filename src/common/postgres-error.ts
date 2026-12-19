import { QueryFailedError } from 'typeorm';

const sqlStates = {
  uniqueViolation: '23505',
  foreignKeyViolation: '23503',
  queryCanceled: '57014',
} as const;

// AI modified: match structured driver fields only. SQL, parameters and server messages can contain credentials.
export function isPostgresError(
  error: unknown,
  condition: keyof typeof sqlStates,
  constraint?: string,
): boolean {
  const cause: unknown =
    error instanceof QueryFailedError ? error.driverError : error;
  return (
    typeof cause === 'object' &&
    cause !== null &&
    'code' in cause &&
    cause.code === sqlStates[condition] &&
    (constraint === undefined ||
      ('constraint' in cause && cause.constraint === constraint))
  );
}

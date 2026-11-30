import { pino } from 'pino';
import { loggingOptions } from './logging.js';

const secret = 'database-secret-must-not-leak';
function capture(level: 'debug' | 'info' = 'info') {
  const records: Record<string, unknown>[] = [];
  const logger = pino(
    loggingOptions({ level, format: 'json' }, 'production', [secret]),
    {
      write(line: string) {
        records.push(JSON.parse(line) as Record<string, unknown>);
      },
    },
  );
  return { records, logger };
}
it('preserves messages, context and structured fields and filters disabled levels', () => {
  const { records, logger } = capture();
  logger.debug({ event: 'disabled' }, 'Diagnostic detail');
  logger.info(
    { context: 'UsersService', event: 'account.disabled', userId: 'u_123' },
    'Account disabled',
  );
  expect(records).toHaveLength(1);
  expect(records[0]).toMatchObject({
    level: 'info',
    message: 'Account disabled',
    context: 'UsersService',
    event: 'account.disabled',
    userId: 'u_123',
    service: 'gnester-lite',
    environment: 'production',
  });
  expect(records[0]?.timestamp).toMatch(/^\d{4}-/);
});
it('redacts nested structured fields and text, including interpolation', () => {
  const { records, logger } = capture('debug');
  logger.info(
    {
      password: secret,
      user: { accessToken: 'nested-token', profile: 'public' },
      query: 'SELECT private',
      request: { body: secret },
    },
    'operation password=%s',
    secret,
  );
  logger.debug(
    'Bearer %s %s',
    'bearer-token',
    `postgres://user:${secret}@host/private`,
  );
  const output = JSON.stringify(records);
  for (const forbidden of [
    secret,
    'nested-token',
    'SELECT private',
    'bearer-token',
    'postgres://',
  ])
    expect(output).not.toContain(forbidden);
  expect(output).toContain('public');
  expect(output).toContain('[REDACTED]');
});
it('retains bounded error diagnostics without driver SQL, enumerable secrets or cycles', () => {
  const { records, logger } = capture();
  const cause = new Error(`password=${secret}`);
  const error = Object.assign(
    new TypeError(`Database operation failed ${secret}`, { cause }),
    {
      code: 'ECONNRESET',
      query: 'SELECT credential FROM users',
      parameters: ['private'],
      privateField: 'never-print-error-properties',
    },
  );
  Object.defineProperty(cause, 'cause', { value: error });
  logger.error({ event: 'http_error', err: error }, 'HTTP handler failed');
  expect(records).toHaveLength(1);
  expect(records[0]).toMatchObject({
    err: { type: 'TypeError', code: 'ECONNRESET' },
  });
  const output = JSON.stringify(records);
  for (const forbidden of [
    secret,
    'SELECT credential',
    'never-print-error-properties',
  ])
    expect(output).not.toContain(forbidden);
  expect(output).toContain('logging.spec');
  expect(output).toContain('[CIRCULAR]');
});
it('bounds arrays, fields, causes and message length and never invokes getters', () => {
  const { records, logger } = capture();
  const fields = {
    nested: { entries: Array.from({ length: 100 }, () => 'x'.repeat(3000)) },
  };
  Object.defineProperty(fields, 'secretGetter', {
    enumerable: true,
    get() {
      throw new Error('Must not evaluate getters');
    },
  });
  logger.info(fields, 'x'.repeat(10000));
  expect(String(records[0]?.message)).toHaveLength(2000);
  expect(JSON.stringify(records).length).toBeLessThan(45000);
});
it('preserves a safe explicit message when logging an Error directly', () => {
  const { records, logger } = capture();
  logger.error(new Error(`password=${secret}`), 'Operation failed');
  expect(records[0]).toMatchObject({
    message: 'Operation failed',
    err: { type: 'Error' },
  });
  expect(JSON.stringify(records)).not.toContain(secret);
});

it('limits deep error chains and aggregate causes while keeping diagnostic locations', () => {
  const { records, logger } = capture();
  let error: Error = new Error('Root failure');
  for (let depth = 0; depth < 10; depth++)
    error = new Error('Nested failure', { cause: error });
  logger.error(
    {
      err: new AggregateError(
        [error, error, error, error],
        'Aggregated failure',
      ),
    },
    'Operation failed',
  );
  const output = JSON.stringify(records);
  expect(output).toContain('[CAUSE_LIMIT]');
  expect(output.length).toBeLessThan(10000);
});

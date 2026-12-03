import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readConfiguration } from './configuration.js';

const base =
  'http:\n  host: 127.0.0.1\n  port: 3000\ndatabase:\n  host: 127.0.0.1\n  port: 15432\n  name: example\n  username: example\n  ssl: false\n';
let rootDirectory: string;
const secret = 'credential-must-not-leak';
beforeEach(() => {
  rootDirectory = mkdtempSync(join(tmpdir(), 'gnester-config-'));
  mkdirSync(join(rootDirectory, 'config'));
  writeFileSync(join(rootDirectory, 'config/default.yaml'), base);
});
afterEach(() => rmSync(rootDirectory, { recursive: true, force: true }));
function read(variables: Record<string, string | undefined> = {}) {
  return readConfiguration({
    entry: 'http',
    rootDirectory,
    variables: { NODE_ENV: 'test', DATABASE_PASSWORD: secret, ...variables },
  });
}
it('uses strict scheduler configuration and keeps test polling opt-in', () => {
  expect(read().scheduler).toEqual({ enabled: false, pollIntervalMs: 30000 });
  expect(
    read({ SCHEDULER_ENABLED: 'true', SCHEDULER_POLL_INTERVAL_MS: '5000' })
      .scheduler.enabled,
  ).toBe(true);
  for (const variables of [
    { SCHEDULER_ENABLED: '' },
    { SCHEDULER_POLL_INTERVAL_MS: '4999' },
    { SCHEDULER_POLL_INTERVAL_MS: '300001' },
  ])
    expect(() => read(variables)).toThrow();
});
describe('Configuration sources and validation', () => {
  it('applies process > local env > YAML without mutating process.env', () => {
    writeFileSync(
      join(rootDirectory, '.env'),
      'PORT=4100\nDATABASE_PASSWORD=local\n',
    );
    const before = { ...process.env };
    expect(read({ NODE_ENV: 'development', PORT: '4200' }).http.port).toBe(
      4200,
    );
    expect(read({ NODE_ENV: 'development' }).http.port).toBe(4100);
    expect(read().http.port).toBe(3000);
    expect(process.env).toEqual(before);
  });
  it.each(['test', 'production'])('ignores .env in %s', (mode) => {
    writeFileSync(
      join(rootDirectory, '.env'),
      'PORT=broken\nDATABASE_PASSWORD=local\n',
    );
    expect(read({ NODE_ENV: mode }).http.port).toBe(3000);
    expect(() =>
      read({ NODE_ENV: mode, DATABASE_PASSWORD: undefined }),
    ).toThrow('DATABASE_PASSWORD');
  });
  it('requires explicit test inputs and determines mode before loading .env', () => {
    writeFileSync(
      join(rootDirectory, '.env'),
      'NODE_ENV=production\nDATABASE_PASSWORD=local',
    );
    expect(() => read({ NODE_ENV: 'development' })).toThrow('.env NODE_ENV');
    vi.stubEnv('NODE_ENV', 'test');
    try {
      expect(() => readConfiguration({ entry: 'http', rootDirectory })).toThrow(
        'explicit test variables',
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });
  it.each(['', 'oops', '0', '65536', '1.2'])(
    'rejects a bad env override %s without fallback',
    (port) => {
      expect(() => read({ PORT: port })).toThrow('PORT');
    },
  );
  it.each([
    'http: [',
    'http: null',
    'http: {}\nhttp: {}',
    'unknown: secret',
    'http: { port: !secret 3000 }',
    'http: { port: !!int 3000 }',
    'http: &http {host: localhost, port: 3000}\ndatabase: *http',
    'database: { password: secret }',
    'http: {port: 0}',
    'http: {host: "${HOST}"}',
  ])('rejects malformed or unsupported YAML: %s', (yaml) => {
    writeFileSync(join(rootDirectory, 'config/default.yaml'), yaml);
    expect(() => read()).toThrow('Invalid configuration:');
  });
  it('requires HTTP configuration only for the HTTP entry but validates supplied fields', () => {
    writeFileSync(
      join(rootDirectory, 'config/default.yaml'),
      base.slice(base.indexOf('database:')),
    );
    const input = {
      rootDirectory,
      variables: { NODE_ENV: 'test', DATABASE_PASSWORD: secret },
    };
    expect(
      readConfiguration({ ...input, entry: 'database' }).database.port,
    ).toBe(15432);
    expect(() => readConfiguration({ ...input, entry: 'http' })).toThrow(
      'HOST',
    );
    expect(() =>
      readConfiguration({
        ...input,
        entry: 'database',
        variables: { ...input.variables, PORT: 'bad' },
      }),
    ).toThrow('PORT');
  });
  it('does not disclose secret values or untrusted YAML key names', () => {
    expect(() => read({ NODE_ENV: secret })).toThrow(
      'Invalid configuration: NODE_ENV',
    );
    writeFileSync(
      join(rootDirectory, 'config/default.yaml'),
      `${secret}: true`,
    );
    try {
      read();
      throw new Error('Expected failure');
    } catch (error) {
      expect(String(error)).not.toContain(secret);
      expect(String(error)).toContain('YAML root');
    }
  });
  it('freezes validated snapshots', () => {
    const configuration = read();
    expect(Object.isFrozen(configuration.database)).toBe(true);
  });
});

describe('Logging configuration', () => {
  it('uses development and production defaults and explicit overrides', () => {
    expect(read({ NODE_ENV: 'development' }).logging).toEqual({
      level: 'debug',
      format: 'pretty',
    });
    expect(read({ NODE_ENV: 'production' }).logging).toEqual({
      level: 'info',
      format: 'json',
    });
    expect(read({ LOG_LEVEL: 'warn', LOG_FORMAT: 'json' }).logging).toEqual({
      level: 'warn',
      format: 'json',
    });
    writeFileSync(
      join(rootDirectory, 'config/default.yaml'),
      base + 'logging: {level: error, format: pretty}\n',
    );
    expect(read().logging).toEqual({ level: 'error', format: 'pretty' });
    expect(read({ LOG_LEVEL: 'debug' }).logging.level).toBe('debug');
  });
  it.each([{ LOG_LEVEL: '' }, { LOG_LEVEL: 'verbose' }, { LOG_FORMAT: 'xml' }])(
    'rejects invalid effective logging overrides',
    (variables) => {
      expect(() => read(variables)).toThrow('Invalid configuration: logging.');
    },
  );
  it.each([
    'logging: null',
    'logging: {level: bogus}',
    'logging: {format: xml}',
    'logging: {redact: false}',
  ])('validates provided YAML even when overridden', (yaml) => {
    writeFileSync(join(rootDirectory, 'config/default.yaml'), base + yaml);
    expect(() => read({ LOG_LEVEL: 'info', LOG_FORMAT: 'json' })).toThrow(
      'Invalid configuration: logging',
    );
  });
});

describe('HTTP deployment and S3 configuration', () => {
  it('uses mode-specific cookie and request-limit defaults', () => {
    expect(read().rateLimit.enabled).toBe(false);
    const production = read({ NODE_ENV: 'production' });
    expect(production.http).toMatchObject({
      cookieSecure: true,
      trustProxy: false,
      shutdownTimeoutMs: 10000,
    });
    expect(production.rateLimit.enabled).toBe(true);
    expect(
      read({ NODE_ENV: 'production', COOKIE_SECURE: 'false' }).http
        .cookieSecure,
    ).toBe(false);
    expect(read({ TRUST_PROXY: '1' }).http.trustProxy).toBe(1);
    expect(read({ TRUST_PROXY: 'true' }).http.trustProxy).toBe(true);
  });
  it.each([
    ['TRUST_PROXY', '0'],
    ['TRUST_PROXY', '11'],
    ['COOKIE_SECURE', 'yes'],
    ['SHUTDOWN_TIMEOUT_MS', '999'],
    ['SHUTDOWN_TIMEOUT_MS', '120001'],
    ['RATE_LIMIT_ENABLED', ''],
    ['RATE_LIMIT_WINDOW_MS', '1.2'],
    ['RATE_LIMIT_LOGIN_MAX', '-1'],
    ['RATE_LIMIT_UPLOAD_MAX', '0'],
    ['RATE_LIMIT_WRITE_MAX', ''],
  ])('rejects invalid %s', (key, input) => {
    expect(() => read({ [key]: input })).toThrow(key);
  });
  it('allows nonsecret S3 defaults and requires credentials from the environment', () => {
    writeFileSync(
      join(rootDirectory, 'config/default.yaml'),
      base +
        'storage: {driver: s3, s3: {bucket: images, region: us-east-1, endpoint: "http://minio:9000", forcePathStyle: true}}',
    );
    expect(() => read()).toThrow('STORAGE_S3_ACCESS_KEY_ID');
    const credentials = {
      STORAGE_S3_ACCESS_KEY_ID: 'key',
      STORAGE_S3_SECRET_ACCESS_KEY: secret,
    };
    expect(read(credentials).storage.s3).toMatchObject({
      bucket: 'images',
      region: 'us-east-1',
      forcePathStyle: true,
    });
    expect(
      read({ ...credentials, STORAGE_DRIVER: 'local' }).storage.s3?.bucket,
    ).toBe('images');
    expect(() =>
      read({ ...credentials, STORAGE_S3_ENDPOINT: 'file:///tmp/test' }),
    ).toThrow('STORAGE_S3_ENDPOINT');
    writeFileSync(
      join(rootDirectory, 'config/default.yaml'),
      base + 'storage: {s3: {secretAccessKey: secret}}',
    );
    expect(() => read(credentials)).toThrow('storage.s3');
  });
});

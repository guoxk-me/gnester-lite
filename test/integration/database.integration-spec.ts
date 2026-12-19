import 'reflect-metadata';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer } from 'node:net';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { setupHttp } from '../../src/bootstrap/http.js';
import { HealthService } from '../../src/health/health.service.js';
import { LoggingRuntime } from '../../src/logging/logging.js';
import { AppModule } from '../../src/app.module.js';
import { AddRoleDataScope1764750000000 } from '../../src/database/migrations/1764750000000-AddRoleDataScope.js';
import { configureDatabase } from '../../src/database/database.config.js';
import { testConfiguration } from '../fixtures/configuration.js';

const executeFile = promisify(execFile);
const testDatabaseName = `gnester_lite_test_${randomBytes(8).toString('hex')}`;
const configuration = testConfiguration(testDatabaseName);
const logging = new LoggingRuntime(configuration);
const output = process.env.GNESTER_TEST_OUTPUT;
const productionBundle = process.env.GNESTER_PRODUCTION_BUNDLE;
if (
  !productionBundle ||
  !productionBundle.startsWith(resolve(tmpdir(), 'gnester-production-'))
)
  throw new Error('Use the isolated production bundle');
if (!output || !output.startsWith(resolve('.test-dist/run-')))
  throw new Error('Use pnpm test:integration for isolated output');
const deploymentVariables = {
  ...process.env,
  NODE_ENV: 'production',
  LOG_LEVEL: 'info',
  LOG_FORMAT: 'json',
  HOST: '127.0.0.1',
  PORT: '3000',
  DATABASE_HOST: configuration.database.host,
  DATABASE_PORT: String(configuration.database.port),
  DATABASE_NAME: testDatabaseName,
  DATABASE_USERNAME: configuration.database.username,
  DATABASE_PASSWORD: configuration.database.password,
  DATABASE_SSL: 'false',
};
const migrationDirectory = resolve(output, 'test/generated-migrations');
let maintenanceConnection: DataSource;
let testConnection: DataSource;
let application: NestExpressApplication | undefined;
let hasCreatedDatabase = false;
const children = new Set<ChildProcess>();

async function executeMigration(...argumentsList: string[]): Promise<string> {
  const { stdout } = await executeFile(
    process.execPath,
    [resolve('node_modules/typeorm/cli.js'), ...argumentsList],
    {
      cwd: tmpdir(),
      env: { ...process.env, GNESTER_TEST_DATABASE: testDatabaseName },
      timeout: 30_000,
    },
  );
  return stdout;
}
async function availablePort(): Promise<number> {
  const reservation = createServer();
  await new Promise<void>((accept) =>
    reservation.listen(0, '127.0.0.1', accept),
  );
  try {
    const address = reservation.address();
    if (!address || typeof address === 'string')
      throw new Error('Expected a local TCP port');
    return address.port;
  } finally {
    await new Promise<void>((accept, reject) =>
      reservation.close((error) => (error ? reject(error) : accept())),
    );
  }
}
async function stop(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise<void>((accept) =>
    child.once('exit', () => accept()),
  );
  child.kill('SIGTERM');
  const timer = setTimeout(() => child.kill('SIGKILL'), 8000);
  try {
    await exited;
  } finally {
    clearTimeout(timer);
  }
}
beforeAll(async () => {
  maintenanceConnection = new DataSource({
    ...configureDatabase(configuration.database),
    database: 'postgres',
  });
  await maintenanceConnection.initialize();
  // AI modified: database names are generated here; ordinary DATABASE_* variables cannot select a target.
  await maintenanceConnection.query(`CREATE DATABASE "${testDatabaseName}"`);
  hasCreatedDatabase = true;
  await mkdir(migrationDirectory, { recursive: true });
  testConnection = new DataSource(configureDatabase(configuration.database));
  await testConnection.initialize();
});
afterAll(async () => {
  for (const child of children) await stop(child);
  await application?.close();
  if (testConnection?.isInitialized) await testConnection.destroy();
  if (maintenanceConnection?.isInitialized) {
    try {
      if (hasCreatedDatabase)
        await maintenanceConnection.query(
          `DROP DATABASE "${testDatabaseName}"`,
        );
    } finally {
      await maintenanceConnection.destroy();
    }
  }
  await logging.close();
});

describe('PostgreSQL foundation', () => {
  it('uses the real Nest connection, detects its failure and releases the pool', async () => {
    const module = await Test.createTestingModule({
      imports: [AppModule.register(configuration, logging)],
    }).compile();
    application = module.createNestApplication();
    application.useLogger(false);
    setupHttp(application, configuration);
    await application.init();
    const connection = application.get(DataSource);
    const databases = await connection.query<{ database: string }[]>(
      'SELECT current_database() AS database',
    );
    expect(databases[0]?.database).toBe(testDatabaseName);
    await request(application.getHttpServer())
      .get('/health/ready')
      .expect(200, { status: 'ok' });
    await connection.destroy();
    await request(application.getHttpServer())
      .get('/health/ready')
      .expect(503, { status: 'unavailable' });
    await request(application.getHttpServer())
      .get('/health/live')
      .expect(200, { status: 'ok' });
    await application.close();
    application = undefined;
    expect(connection.isInitialized).toBe(false);
  });
  it('discards a timed-out probe connection before another query can borrow it', async () => {
    const database = new DataSource({
      ...configureDatabase(configuration.database),
      extra: { max: 1 },
    });
    await database.initialize();
    const runner = database.createQueryRunner();
    const client: unknown = await runner.connect();
    const postgres = client as {
      query(query: { text: string; query_timeout: number }): Promise<unknown>;
    };
    const identities: { pid: number }[] = await runner.query(
      'SELECT pg_backend_pid() AS pid',
    );
    const query = postgres.query.bind(postgres);
    // AI modified: force a real read timeout without delaying unrelated database connections.
    const probe = vi
      .spyOn(postgres, 'query')
      .mockImplementationOnce(() =>
        query({ text: 'SELECT pg_sleep(2)', query_timeout: 800 }),
      );
    const runners = vi
      .spyOn(database, 'createQueryRunner')
      .mockReturnValueOnce(runner);
    try {
      const health = new HealthService(database);
      expect(await health.isReady()).toBe(false);
      const next = database.createQueryRunner();
      try {
        const nextClient: unknown = await next.connect();
        const response = await (
          nextClient as {
            query(query: {
              text: string;
              query_timeout: number;
            }): Promise<{ rows: { pid: number }[] }>;
          }
        ).query({ text: 'SELECT pg_backend_pid() AS pid', query_timeout: 300 });
        expect(response.rows[0]?.pid).not.toBe(identities[0]?.pid);
      } finally {
        await next.release();
      }
    } finally {
      probe.mockRestore();
      runners.mockRestore();
      await runner.release();
      await database.destroy();
    }
  });
  it('upgrades and rolls back existing role rows without changing their identity', async () => {
    const runner = testConnection.createQueryRunner();
    const migration = new AddRoleDataScope1764750000000();
    await runner.connect();
    await runner.startTransaction();
    try {
      // AI modified: temp roles shadow the real table and exercise the migration with a legacy record.
      await runner.query(
        'CREATE TEMP TABLE roles (id integer PRIMARY KEY) ON COMMIT DROP',
      );
      await runner.query('INSERT INTO roles (id) VALUES (99)');
      await migration.up(runner);
      expect(await runner.query('SELECT * FROM roles')).toEqual([
        { id: 99, data_scope: 'all', custom_dept_ids: [] },
      ]);
      await runner.query("UPDATE roles SET data_scope = 'self' WHERE id = 99");
      await migration.down(runner);
      expect(await runner.query('SELECT * FROM roles')).toEqual([{ id: 99 }]);
    } finally {
      await runner.rollbackTransaction();
      await runner.release();
    }
  });

  it('generates, runs and reverts an ESM migration from a different working directory', async () => {
    const fixtureSource = resolve(
      output,
      'test/fixtures/migration-data-source.js',
    );
    await executeMigration(
      'migration:generate',
      resolve(migrationDirectory, 'MigrationProbe'),
      '-d',
      fixtureSource,
      '--outputJs',
      '--esm',
    );
    const migrationFiles = await readdir(migrationDirectory);
    expect(migrationFiles).toHaveLength(1);
    const migrationSql = await readFile(
      resolve(migrationDirectory, migrationFiles[0]!),
      'utf8',
    );
    expect(migrationSql).toContain('CREATE TABLE "migration_probe"');
    expect(migrationSql).toMatch(/timestamp with time zone/i);
    await executeMigration('migration:run', '-d', fixtureSource);
    await testConnection.query(
      'INSERT INTO migration_probe (id) VALUES ($1)',
      [1],
    );
    const probes = await testConnection.query<
      { id: number; created_at: Date }[]
    >('SELECT id, created_at FROM migration_probe');
    expect(probes[0]?.created_at).toBeInstanceOf(Date);
    expect(
      await executeMigration('migration:show', '-d', fixtureSource),
    ).toContain('[X]');
    await executeMigration('migration:revert', '-d', fixtureSource);
    const tables = await testConnection.query<{ table: string | null }[]>(
      "SELECT to_regclass('public.migration_probe') AS table",
    );
    expect(tables[0]?.table).toBeNull();
  });
  it('runs both admin commands against the isolated database without starting polling workers', async () => {
    const options = {
      cwd: tmpdir(),
      timeout: 15000,
      env: { ...deploymentVariables, SCHEDULER_ENABLED: 'true' },
    };
    await executeFile(
      process.execPath,
      [
        resolve(productionBundle, 'node_modules/typeorm/cli.js'),
        'migration:run',
        '-d',
        resolve(productionBundle, 'dist/database/data-source.js'),
      ],
      options,
    );
    // AI modified: fail immediately if either command schedules recurring work, even for an unref'ed timer.
    const runAdmin = (
      command: 'admin-init' | 'admin-recover',
      username: string,
    ) =>
      executeFile(
        process.execPath,
        [
          '--input-type=module',
          '-e',
          `globalThis.setInterval = () => { throw new Error('Unexpected polling worker'); };
           await import(process.argv[1]);`,
          resolve(productionBundle, 'dist/commands', command + '.js'),
          username,
        ],
        options,
      );
    const initial = await runAdmin('admin-init', 'cli_admin');
    expect(initial.stderr).toBe('');
    expect(initial.stdout).toMatch(
      /^Super admin initialized\.\nUsername: cli_admin\n/,
    );
    expect(initial.stdout.match(/Temporary Password/g)).toHaveLength(1);
    const skipped = await runAdmin('admin-init', 'cli_admin');
    expect(skipped.stdout).toContain('already initialized');
    expect(skipped.stdout).not.toContain('Temporary Password');
    const recovered = await runAdmin('admin-recover', 'cli_admin');
    expect(recovered.stdout).toContain('all old sessions revoked');
    expect(recovered.stdout.match(/Temporary Password/g)).toHaveLength(1);
    await expect(runAdmin('admin-recover', 'missing')).rejects.toMatchObject({
      code: 1,
      stdout: '',
      stderr: 'admin:recover failed: 指定的超级管理员账号不存在\n',
    });
  });

  it.each(['production', 'development'] as const)(
    'starts the %s ESM bundle and flushes its final SIGTERM log',
    async (mode) => {
      const port = await availablePort();
      const runtime =
        mode === 'production' ? productionBundle : resolve(output, 'runtime');
      if (mode === 'production')
        expect(existsSync(resolve(runtime, 'node_modules/pino-pretty'))).toBe(
          false,
        );
      await writeFile(
        resolve(runtime, '.env'),
        'PORT=invalid\nDATABASE_PASSWORD=must-not-use-local-env\n',
      );
      const baseline = await maintenanceConnection.query<{ pid: number }[]>(
        'SELECT pid FROM pg_stat_activity WHERE datname = $1',
        [testDatabaseName],
      );
      const baselinePids = new Set(baseline.map((session) => session.pid));
      const child = spawn(
        process.execPath,
        [resolve(runtime, 'dist/main.js')],
        {
          cwd: tmpdir(),
          stdio: ['ignore', 'pipe', 'pipe'],
          env: {
            ...deploymentVariables,
            NODE_ENV: mode,
            LOG_LEVEL: 'info',
            LOG_FORMAT: mode === 'production' ? 'json' : 'pretty',
            HOST: '127.0.0.1',
            PORT: String(port),
            DATABASE_HOST: configuration.database.host,
            DATABASE_PORT: String(configuration.database.port),
            DATABASE_NAME: testDatabaseName,
            DATABASE_USERNAME: configuration.database.username,
            DATABASE_PASSWORD: configuration.database.password,
            DATABASE_SSL: 'false',
          },
        },
      );
      children.add(child);
      let logs = '';
      child.stdout?.on('data', (chunk: Buffer) => {
        logs += chunk.toString();
      });
      child.stderr?.on('data', (chunk: Buffer) => {
        logs += chunk.toString();
      });
      let isReady = false;
      for (let attempt = 0; attempt < 60; attempt++) {
        try {
          const response = await fetch(
            `http://127.0.0.1:${port}/health/ready`,
            {
              signal: AbortSignal.timeout(1000),
            },
          );
          if (response.ok) {
            expect(await response.json()).toEqual({ status: 'ok' });
            isReady = true;
            break;
          }
        } catch {
          /* The child may still be starting. */
        }
        if (child.exitCode !== null) break;
        await delay(100);
      }
      try {
        expect(isReady, logs).toBe(true);
        await stop(child);
        expect(child.signalCode).not.toBe('SIGKILL');
        expect(logs).toContain('http_listening');
        expect(logs).toContain('shutdown_started');
        expect(logs).toContain('shutdown_completed');
        expect(child.exitCode).toBe(0);
        expect(logs).not.toContain('http_request');
        expect(logs).not.toContain(configuration.database.password);
        if (mode === 'production') {
          const entries = logs
            .trim()
            .split('\n')
            .map((line) => JSON.parse(line) as { event?: string });
          expect(entries.at(-1)?.event).toBe('shutdown_completed');
        } else {
          expect(logs).toContain('HTTP server listening');
          expect(logs).toContain('Application shutdown completed');
          expect(logs.trim().startsWith('{')).toBe(false);
        }
        const sessions = await maintenanceConnection.query<{ pid: number }[]>(
          'SELECT pid FROM pg_stat_activity WHERE datname = $1',
          [testDatabaseName],
        );
        // AI modified: an earlier timed-out query may still be finishing on the server; child-owned connections must disappear.
        expect(sessions.every((session) => baselinePids.has(session.pid))).toBe(
          true,
        );
      } finally {
        await stop(child);
      }
    },
  );
  it('fails startup safely when PostgreSQL is unreachable', async () => {
    try {
      await executeFile(
        process.execPath,
        [resolve(output, 'runtime/dist/main.js')],
        {
          cwd: tmpdir(),
          timeout: 10_000,
          env: {
            ...deploymentVariables,
            NODE_ENV: 'production',
            HOST: '127.0.0.1',
            PORT: '3000',
            DATABASE_HOST: '127.0.0.1',
            DATABASE_NAME: testDatabaseName,
            DATABASE_USERNAME: configuration.database.username,
            DATABASE_SSL: 'false',
            DATABASE_PORT: '1',
            DATABASE_PASSWORD: 'never-print-this-password',
          },
        },
      );
      throw new Error('Expected startup failure');
    } catch (error) {
      const failure = error as Error & {
        code?: number;
        stdout?: string;
        stderr?: string;
      };
      expect(failure.code).toBe(1);
      expect(`${failure.stdout}${failure.stderr}`).toContain('startup_failed');
      expect(`${failure.stdout}${failure.stderr}`).not.toContain(
        'never-print-this-password',
      );
    }
  });
  it('reports configuration failure before Nest DI without leaking the invalid value', async () => {
    try {
      await executeFile(
        process.execPath,
        [resolve(productionBundle, 'dist/main.js')],
        {
          cwd: tmpdir(),
          timeout: 10000,
          env: {
            ...deploymentVariables,
            LOG_LEVEL: 'private-invalid-level',
          },
        },
      );
      throw new Error('Expected configuration failure');
    } catch (error) {
      const failure = error as Error & { code?: number; stderr?: string };
      expect(failure.code).toBe(1);
      const entry = JSON.parse(failure.stderr!.trim()) as Record<
        string,
        unknown
      >;
      expect(entry.event).toBe('startup_failed');
      expect(entry.configurationField).toBe('logging.level');
      expect(failure.stderr).not.toContain('private-invalid-level');
    }
  });
  it('cleans up and writes safe diagnostics when the HTTP port is occupied', async () => {
    const occupied = createServer();
    await new Promise<void>((accept) =>
      occupied.listen(0, '127.0.0.1', accept),
    );
    const address = occupied.address();
    if (!address || typeof address === 'string')
      throw new Error('Expected a local TCP port');
    try {
      await executeFile(
        process.execPath,
        [resolve(productionBundle, 'dist/main.js')],
        {
          cwd: tmpdir(),
          timeout: 10000,
          env: { ...deploymentVariables, PORT: String(address.port) },
        },
      );
      throw new Error('Expected listen failure');
    } catch (error) {
      const failure = error as Error & {
        code?: number;
        stdout?: string;
        stderr?: string;
      };
      expect(failure.code).toBe(1);
      const logs = `${failure.stdout}${failure.stderr}`;
      expect(logs).toContain('startup_failed');
      expect(logs).toContain('EADDRINUSE');
      expect(logs).not.toContain(configuration.database.password);
    } finally {
      await new Promise<void>((accept) => occupied.close(() => accept()));
    }
  });
  it('fails safely when pretty is requested without the development transport', async () => {
    try {
      await executeFile(
        process.execPath,
        [resolve(productionBundle, 'dist/main.js')],
        {
          cwd: tmpdir(),
          timeout: 10000,
          env: { ...deploymentVariables, LOG_FORMAT: 'pretty' },
        },
      );
      throw new Error('Expected missing transport failure');
    } catch (error) {
      const failure = error as Error & { code?: number; stderr?: string };
      expect(failure.code).toBe(1);
      expect(JSON.parse(failure.stderr!.trim())).toMatchObject({
        event: 'startup_failed',
      });
      expect(failure.stderr).not.toContain(configuration.database.password);
    }
  });
  it('bounds SIGINT shutdown if HTTP connections cannot drain', async () => {
    const port = await availablePort();
    // AI modified: hold the real Nest close hook open in a disposable child process.
    await expect(
      executeFile(
        process.execPath,
        [
          '--input-type=module',
          '-e',
          `import { Server } from 'node:http';
           await import(process.argv[1]);
           Server.prototype.close = function () { return this; };
           process.kill(process.pid, 'SIGINT');`,
          resolve(productionBundle, 'dist/main.js'),
        ],
        {
          cwd: tmpdir(),
          timeout: 10000,
          env: {
            ...deploymentVariables,
            PORT: String(port),
            SHUTDOWN_TIMEOUT_MS: '1000',
          },
        },
      ),
    ).rejects.toMatchObject({
      code: 1,
      stdout: expect.stringContaining('shutdown_started'),
      stderr:
        JSON.stringify({
          event: 'shutdown_timeout',
          signal: 'SIGINT',
          shutdownTimeoutMs: 1000,
        }) + '\n',
    });
  });
  it.each(['uncaughtException', 'unhandledRejection'] as const)(
    'logs and flushes %s before exiting with failure',
    async (kind) => {
      const port = await availablePort();
      const trigger =
        kind === 'uncaughtException'
          ? "setImmediate(() => { throw new Error('password=process-private'); });"
          : "void Promise.reject(new Error('token=process-private'));";
      try {
        await executeFile(
          process.execPath,
          [
            '--input-type=module',
            '-e',
            `await import(process.argv[1]); ${trigger}`,
            resolve(productionBundle, 'dist/main.js'),
          ],
          {
            cwd: tmpdir(),
            timeout: 10000,
            env: { ...deploymentVariables, PORT: String(port) },
          },
        );
        throw new Error('Expected a fatal process exit');
      } catch (error) {
        const failure = error as Error & {
          code?: number;
          stdout?: string;
          stderr?: string;
        };
        expect(failure.code).toBe(1);
        const records = `${failure.stdout}${failure.stderr}`
          .trim()
          .split('\n')
          .map(
            (line) => JSON.parse(line) as { level?: string; event?: string },
          );
        expect(records.filter((entry) => entry.level === 'fatal')).toHaveLength(
          1,
        );
        expect(records.at(-1)?.event).toBe('shutdown_completed');
        expect(JSON.stringify(records)).not.toContain('process-private');
      }
    },
  );
});

import { setupSwagger } from '../../src/openapi/swagger.js';
import { Test } from '@nestjs/testing';
import { ConfigService, getConfigToken } from '@nestjs/config';
import {
  Controller,
  Get,
  Param,
  Inject,
  Global,
  Module,
  SetMetadata,
} from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DataSource } from 'typeorm';
import request from 'supertest';
import type { Server } from 'node:http';
import { setupHttp } from '../../src/bootstrap/http.js';
import { AppService } from '../../src/app.service.js';
import type { Extension } from '../../src/config/extensions.config.js';
import { JobsService } from '../../src/modules/jobs/jobs.service.js';
import { BackgroundTasksService } from '../../src/modules/tasks/background-tasks.service.js';
import { NotificationsService } from '../../src/modules/notifications/notifications.service.js';
import { DictsService } from '../../src/modules/dicts/dicts.service.js';
import { AppModule } from '../../src/app.module.js';
import { DatabaseModule } from '../../src/database/database.module.js';
import { PinoLogger } from 'nestjs-pino';
import { setTimeout as delay } from 'node:timers/promises';
import { LoggingRuntime } from '../../src/logging/logging.js';
import { HealthService } from '../../src/health/health.service.js';
import { testConfiguration } from '../fixtures/configuration.js';

const query = vi.fn().mockResolvedValue([]);
const end = vi.fn().mockResolvedValue(undefined);
const release = vi.fn().mockResolvedValue(undefined);
const connection = {
  // AI modified: forFeature resolves repositories during compilation. These HTTP tests never issue business queries.
  options: { type: 'postgres' },
  entityMetadatas: [],
  getRepository: () => ({}),
  isInitialized: true,
  createQueryRunner: () => ({ connect: async () => ({ query, end }), release }),
};
// AI modified: lightweight HTTP tests replace only the database boundary.
@Global()
@Module({
  providers: [{ provide: DataSource, useValue: connection }],
  exports: [DataSource],
})
class HttpTestDatabaseModule {}

// AI modified: concurrency exercises the real PinoLogger ALS path, not a mocked logging API.
@SetMetadata('isPublic', true)
@Controller('logging-test')
class LoggingTestController {
  constructor(@Inject(PinoLogger) private readonly logger: PinoLogger) {
    logger.setContext(LoggingTestController.name);
  }
  @Get('context/:marker')
  async context(@Param('marker') marker: string) {
    this.logger.info({ event: 'test.before', marker }, 'Before await');
    await delay(marker === 'abort' ? 200 : marker === 'alpha' ? 20 : 5);
    this.logger.info({ event: 'test.after', marker }, 'After await');
    return { marker };
  }
}
const events: Record<string, unknown>[] = [];
const logging = new LoggingRuntime(testConfiguration(), {
  write(line: string) {
    events.push(JSON.parse(line) as Record<string, unknown>);
  },
});
afterAll(async () => {
  await logging.close();
});
describe('HTTP foundation', () => {
  let app: NestExpressApplication<Server>;
  async function startApp(
    mode: 'test' | 'development' | 'production',
    configuration = testConfiguration(),
  ) {
    query.mockReset().mockResolvedValue([]);
    release.mockClear();
    end.mockClear();
    events.length = 0;
    connection.isInitialized = true;
    const module = await Test.createTestingModule({
      imports: [AppModule.register(configuration, logging)],
      controllers: [LoggingTestController],
    })
      .overrideModule(DatabaseModule)
      .useModule(HttpTestDatabaseModule)
      .compile();
    app = module.createNestApplication();
    app.useLogger(logging.logger);
    setupHttp(app, configuration);
    setupSwagger(app, mode);
    await app.init();
    events.length = 0;
  }
  beforeEach(() => startApp('test'));
  afterEach(async () => {
    await app.close();
  });
  // AI modified: two Nest applications in one process must never share a mutable configuration.
  it('injects the frozen namespaces from each entry and ignores unvalidated process variables', async () => {
    const configuration = testConfiguration('second_app');
    const second = await Test.createTestingModule({
      imports: [AppModule.register(configuration, logging)],
    })
      .overrideModule(DatabaseModule)
      .useModule(HttpTestDatabaseModule)
      .compile();
    try {
      vi.stubEnv('DATABASE_NAME', 'unexpected_fallback');
      const config = second.get(ConfigService);
      expect(config.get('DATABASE_NAME')).toBeUndefined();
      expect(config.get('database.name')).toBe('second_app');
      expect(app.get(ConfigService).get('database.name')).toBe(
        'gnester_lite_http_test',
      );
      for (const group of [
        'database',
        'storage',
        'http',
        'scheduler',
        'extensions',
        'rateLimit',
        'logging',
      ] as const)
        expect(second.get(getConfigToken(group))).toBe(configuration[group]);
      expect(second.get(getConfigToken('auth'))).toEqual({
        authenticatorKey: configuration.authenticatorKey,
      });
    } finally {
      vi.unstubAllEnvs();
      await second.close();
    }
  });
  // AI modified: verify real Nest registrations and their Swagger surface for each supported extension.
  const extensionRoutes = {
    ai: '/api/ai/conversations',
    departments: '/api/departments/tree',
    tasks: '/api/tasks',
    dicts: '/api/dicts/types',
    notifications: '/api/notifications',
    dashboard: '/api/dashboard/overview',
    jobs: '/api/jobs',
    'system-monitor': '/api/system/monitor',
    'file-management': '/api/files/summary',
    imports: '/api/users/import',
  } satisfies Record<Extension, string>;

  it('keeps authentication and shared file access in core without registering extension routes or workers', async () => {
    await app.close();
    await startApp('test', {
      ...testConfiguration(),
      extensions: [],
      scheduler: { enabled: true, pollIntervalMs: 5000 },
    });
    const server = app.getHttpServer();
    const { body } = await request(server).get('/docs-json').expect(200);
    for (const path of Object.values(extensionRoutes))
      expect(body.paths[path]).toBeUndefined();
    for (const path of [
      '/api/auth/authenticator',
      '/api/auth/recover',
      '/api/security/failed-logins',
      '/api/users',
      '/api/roles',
      '/api/audit-logs',
      '/api/settings/public',
      '/api/files/upload',
      '/api/files/{id}/content',
    ]) {
      expect(body.paths[path]).toBeDefined();
    }
    for (const path of [
      '/api/tasks',
      '/api/jobs',
      '/api/files',
      '/api/notifications/stream',
    ]) {
      await request(server).get(path).expect(404);
    }
    await request(server).post('/api/users/import').expect(404);
    await request(server).get('/api/users').expect(401);
    expect(() => app.get(JobsService)).toThrow();
    expect(() => app.get(BackgroundTasksService)).toThrow();
    expect(() => app.get(NotificationsService)).toThrow();
    expect(() => app.get(DictsService)).toThrow();
  });

  it.each(testConfiguration().extensions)(
    'can start %s without any other extension',
    async (extension) => {
      await app.close();
      await startApp('test', {
        ...testConfiguration(),
        extensions: [extension],
      });
      const { body } = await request(app.getHttpServer())
        .get('/docs-json')
        .expect(200);
      for (const [name, path] of Object.entries(extensionRoutes))
        expect(Object.hasOwn(body.paths, path)).toBe(name === extension);
      expect(
        body.paths['/api/dicts/types/{typeId}/items/import'],
      ).toBeUndefined();
      if (extension === 'tasks') expect(() => app.get(JobsService)).toThrow();
      if (extension === 'jobs')
        expect(() => app.get(BackgroundTasksService)).toThrow();
    },
  );

  it('publishes health and auth contracts alongside Swagger UI', async () => {
    const server = app.getHttpServer();
    await request(server)
      .get('/docs')
      .expect(200)
      .expect(/Swagger UI/);
    const { body } = await request(server).get('/docs-json').expect(200);
    expect(body.paths['/health/ready'].get.responses).toHaveProperty('503');
    expect(
      body.paths['/api/auth/session'].get.responses['200'].content[
        'application/json'
      ].schema.$ref,
    ).toContain('NullableSessionEnvelopeDto');
    expect(
      body.paths['/api/auth/login'].post.requestBody.content['application/json']
        .schema.$ref,
    ).toContain('LoginRequestDto');
    expect(body.components.schemas.AppErrorResponseDto.required).toContain(
      'requestId',
    );
  });
  it('leaves all documentation routes unregistered in production', async () => {
    await app.close();
    await startApp('production');
    for (const path of ['/docs', '/docs-json', '/docs-yaml']) {
      await request(app.getHttpServer()).get(path).expect(404);
    }
  });
  it('sets security headers and a request ID before limiting writes or parsing JSON', async () => {
    await app.close();
    const configuration = testConfiguration();
    await startApp('test', {
      ...configuration,
      rateLimit: { ...configuration.rateLimit, enabled: true, loginMax: 1 },
    });
    // AI modified: keep one listener open so both requests use the same limiter window.
    await app.listen(0, '127.0.0.1');
    const sendMalformedLogin = () =>
      request(app.getHttpServer())
        .post('/api/auth/login')
        .set('Content-Type', 'application/json')
        .send('{');
    const malformed = await sendMalformedLogin().expect(400);
    const limited = await sendMalformedLogin().expect(429);
    for (const response of [malformed, limited]) {
      expect(response.headers['x-powered-by']).toBeUndefined();
      expect(response.headers['x-frame-options']).toBe('DENY');
      expect(response.headers['x-content-type-options']).toBe('nosniff');
      expect(response.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
      expect(response.body.requestId).toBe(response.headers['x-request-id']);
    }
    expect(limited.body.code).toBe('RATE_LIMITED');
  });
  it('preserves the starter endpoint and generates trusted request IDs', async () => {
    const response = await request(app.getHttpServer())
      .get('/?token=secret')
      .set('X-Request-Id', 'untrusted-secret')
      .set('Authorization', 'Bearer secret')
      .expect(200)
      .expect('Hello World!');
    expect(response.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    expect(events[0]).toMatchObject({
      route: '/',
      status: 200,
      requestId: response.headers['x-request-id'],
    });
    expect(JSON.stringify(events)).not.toContain('secret');
  });
  it('does not expose unmatched URL or error details', async () => {
    const response = await request(app.getHttpServer())
      .get('/secret?password=secret')
      .expect(404);
    expect(response.body).toEqual({
      statusCode: 404,
      requestId: response.headers['x-request-id'],
    });
    expect(events[0]?.route).toBe('<unmatched>');
    expect(JSON.stringify(events)).not.toContain('secret');
  });
  it('correlates parser errors and hides unexpected application errors', async () => {
    const malformed = await request(app.getHttpServer())
      .post('/')
      .set('Content-Type', 'application/json')
      .send('{secret')
      .expect(400);
    expect(malformed.body.requestId).toBe(malformed.headers['x-request-id']);
    expect(malformed.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    vi.spyOn(app.get(AppService), 'getHello').mockImplementation(() => {
      throw new Error('password=secret', {
        cause: new Error('token=private-cause'),
      });
    });
    const failure = await request(app.getHttpServer()).get('/').expect(500);
    expect(failure.body).toEqual({
      statusCode: 500,
      requestId: failure.headers['x-request-id'],
    });
    expect(events.filter((entry) => entry.event === 'http_error')).toHaveLength(
      1,
    );
    expect(
      events.find((entry) => entry.event === 'http_error')?.requestId,
    ).toBe(failure.headers['x-request-id']);
    expect(JSON.stringify(events)).not.toContain('private-cause');
  });
  it.each([
    [
      'oversized JSON',
      'application/json',
      JSON.stringify({ secret: 'x'.repeat(110000) }),
      413,
    ],
    ['unsupported charset', 'application/json; charset=invalid', '{}', 415],
  ])(
    'preserves the status of %s without leaking parser details',
    async (_scenario, contentType, payload, status) => {
      const response = await request(app.getHttpServer())
        .post('/')
        .set('Content-Type', contentType)
        .send(payload)
        .expect(status);
      expect(response.body).toEqual({
        statusCode: status,
        requestId: response.headers['x-request-id'],
      });
      expect(
        events.filter((entry) => entry.event === 'http_error'),
      ).toHaveLength(0);
      expect(events[0]?.status).toBe(status);
      expect(JSON.stringify(events)).not.toContain('secret');
    },
  );
  it.each([
    [{ statusCode: 200, message: 'secret' }, 500],
    [{ statusCode: 700, message: 'secret' }, 500],
    [{ statusCode: '413', message: 'secret' }, 500],
    [Object.assign(new Error('secret'), { statusCode: 413 }), 500],
    [{ statusCode: 413, message: 'secret' }, 413],
  ])(
    'validates third-party error statuses without echoing messages',
    async (exception, status) => {
      vi.spyOn(app.get(AppService), 'getHello').mockImplementation(() => {
        throw exception;
      });
      const response = await request(app.getHttpServer())
        .get('/')
        .expect(status);
      expect(response.body).toEqual({
        statusCode: status,
        requestId: response.headers['x-request-id'],
      });
    },
  );
  it('provides public minimal probes and keeps liveness independent of the database', async () => {
    await request(app.getHttpServer())
      .get('/health/ready')
      .expect(200, { status: 'ok' });
    query.mockRejectedValue(new Error('password=secret'));
    await request(app.getHttpServer())
      .get('/health/ready')
      .expect(503, { status: 'unavailable' });
    await request(app.getHttpServer())
      .get('/health/live')
      .expect(200, { status: 'ok' });
    app.get(HealthService).beforeApplicationShutdown();
    await request(app.getHttpServer())
      .get('/health/ready')
      .expect(503, { status: 'unavailable' });
    expect(release).toHaveBeenCalledTimes(2);
    expect(end).toHaveBeenCalledTimes(1);
    expect(
      events.filter((entry) => entry.event === 'http_request'),
    ).toHaveLength(2);
    expect(events.every((entry) => entry.status === 503)).toBe(true);
  });
  it('isolates concurrent business logs and shares the matching request ID across awaits', async () => {
    const [alpha, beta] = await Promise.all(
      ['alpha', 'beta'].map((marker) =>
        request(app.getHttpServer())
          .get(`/logging-test/context/${marker}`)
          .expect(200),
      ),
    );
    for (const [marker, response] of [
      ['alpha', alpha],
      ['beta', beta],
    ] as const) {
      const businessLogs = events.filter((entry) => entry.marker === marker);
      expect(businessLogs).toHaveLength(2);
      expect(
        businessLogs.every(
          (entry) =>
            entry.requestId === response.headers['x-request-id'] &&
            entry.context === 'LoggingTestController',
        ),
      ).toBe(true);
    }
    expect(alpha.headers['x-request-id']).not.toBe(
      beta.headers['x-request-id'],
    );
    expect(
      events.filter((entry) => entry.event === 'http_request'),
    ).toHaveLength(2);
  });
  it('records an interrupted request once as 499', async () => {
    const interrupted = request(app.getHttpServer())
      .get('/logging-test/context/abort')
      .end(() => undefined);
    await vi.waitFor(
      () => expect(events.some((entry) => entry.marker === 'abort')).toBe(true),
      { interval: 1, timeout: 100 },
    );
    interrupted.abort();
    await vi.waitFor(
      () =>
        expect(
          events.filter((entry) => entry.event === 'http_request'),
        ).toHaveLength(1),
      { interval: 1 },
    );
    expect(
      events.find((entry) => entry.event === 'http_request'),
    ).toMatchObject({ status: 499, level: 'warn' });
    await delay(220);
  });
});

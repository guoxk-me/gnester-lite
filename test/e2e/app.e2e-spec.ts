import { setupSwagger } from '../../src/openapi/swagger.js';
import { Test } from '@nestjs/testing';
import {
  Controller,
  Get,
  Param,
  Inject,
  Global,
  Module,
  SetMetadata,
  type INestApplication,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import request from 'supertest';
import type { Server } from 'node:http';
import { registerRequestLogging } from '../../src/logging/request-logging.middleware.js';
import { AppService } from '../../src/app.service.js';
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
  let app: INestApplication<Server>;
  async function startApp(mode: 'test' | 'development' | 'production') {
    query.mockReset().mockResolvedValue([]);
    release.mockClear();
    end.mockClear();
    events.length = 0;
    connection.isInitialized = true;
    const module = await Test.createTestingModule({
      imports: [AppModule.register(testConfiguration(), logging)],
      controllers: [LoggingTestController],
    })
      .overrideModule(DatabaseModule)
      .useModule(HttpTestDatabaseModule)
      .compile();
    app = module.createNestApplication();
    app.useLogger(logging.logger);
    registerRequestLogging(app);
    setupSwagger(app, mode);
    await app.init();
    events.length = 0;
  }
  beforeEach(() => startApp('test'));
  afterEach(async () => {
    await app.close();
  });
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

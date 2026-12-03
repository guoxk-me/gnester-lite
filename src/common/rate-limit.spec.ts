import { ExpressAdapter } from '@nestjs/platform-express';
import type { Express } from 'express';
import request from 'supertest';
import { createWriteRateLimiter } from './rate-limit.middleware.js';
import { securityHeaders } from './security-headers.middleware.js';

it('limits writes by trusted client and action without consuming read or health quotas', async () => {
  const app: Express = new ExpressAdapter().getInstance();
  app.set('trust proxy', 1);
  app.use(securityHeaders);
  const limiter = createWriteRateLimiter({
    enabled: true,
    windowMs: 60000,
    loginMax: 1,
    uploadMax: 1,
    writeMax: 2,
  });
  app.use(limiter.handle);
  app.use((_req, res) => {
    res.status(204).end();
  });
  const client = request(app);
  const post = (path: string, ip = '192.0.2.1') =>
    client.post(path).set('X-Forwarded-For', ip);
  try {
    await post('/api/auth/login')
      .expect(204)
      .expect('X-RateLimit-Remaining', '0');
    const blocked = await post('/API/auth/Login/?v=1')
      .expect(429)
      .expect('Retry-After', '60');
    expect(blocked.body).toMatchObject({
      statusCode: 429,
      code: 'RATE_LIMITED',
    });
    await post('/api/auth/verify-password').expect(429);
    await post('/API/auth/verify-password/', '192.0.2.2').expect(204);
    await post('/api/auth/login', '192.0.2.2').expect(429);
    await post('/api/files/upload').expect(204);
    await post('/api/files/upload').expect(429);
    await post('/api/users').expect(204);
    await post('/api/users').expect(204);
    await post('/api/dicts').expect(429);
    await client
      .get('/health/live')
      .expect(204)
      .expect('X-Content-Type-Options', 'nosniff');
    await client.get('/api/users').expect(204);
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 60000);
    try {
      await post('/api/auth/login').expect(204);
    } finally {
      clock.mockRestore();
    }
  } finally {
    limiter.close();
  }
});

it('counts recent writes on both sides of the first request expiry', async () => {
  const app: Express = new ExpressAdapter().getInstance();
  const limiter = createWriteRateLimiter({
    enabled: true,
    windowMs: 10000,
    loginMax: 2,
    uploadMax: 2,
    writeMax: 2,
  });
  app.use(limiter.handle);
  app.use((_request, response) => {
    response.status(204).end();
  });
  const post = () => request(app).post('/api/auth/login');
  const clock = vi.spyOn(Date, 'now').mockReturnValue(100000);
  try {
    await post().expect(204);
    clock.mockReturnValue(109900);
    await post().expect(204);
    clock.mockReturnValue(110001);
    await post().expect(204);
    await post().expect(429).expect('Retry-After', '10');
    clock.mockReturnValue(119900);
    await post().expect(204);
  } finally {
    clock.mockRestore();
    limiter.close();
  }
});

it('bounds tracked keys under distinct-IP bursts while keeping active keys', async () => {
  const app: Express = new ExpressAdapter().getInstance();
  app.set('trust proxy', 1);
  const limiter = createWriteRateLimiter(
    {
      enabled: true,
      windowMs: 60000,
      loginMax: 1,
      uploadMax: 1,
      writeMax: 1,
    },
    { maxKeys: 2 },
  );
  app.use(limiter.handle);
  app.use((_request, response) => {
    response.status(204).end();
  });
  const post = (ip: string) =>
    request(app).post('/api/users').set('X-Forwarded-For', ip);
  try {
    await post('198.51.100.1').expect(204);
    await post('198.51.100.2').expect(204);
    // Refresh 198.51.100.1 so 198.51.100.2 is the oldest tracked key when capacity is exceeded.
    await post('198.51.100.1').expect(429);
    await post('198.51.100.3').expect(204);
    // Active key stays rate-limited; evicted oldest key is allowed again.
    await post('198.51.100.1').expect(429);
    await post('198.51.100.2').expect(204);
  } finally {
    limiter.close();
  }
});

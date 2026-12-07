import { ERROR_CODES } from './error-codes.js';
import type { RequestHandler } from 'express';
import type { RateLimitConfiguration } from '../config/configuration.js';

const DEFAULT_MAX_TRACKED_KEYS = 50_000;

export function createWriteRateLimiter(
  configuration: RateLimitConfiguration,
  options?: { readonly maxKeys?: number },
): {
  handle: RequestHandler;
  close: () => void;
} {
  const maxKeys = Math.max(1, options?.maxKeys ?? DEFAULT_MAX_TRACKED_KEYS);
  const windows = new Map<string, number[]>();
  const sweepExpired = (cutoff: number) => {
    for (const [key, timestamps] of windows) {
      if (!timestamps.length || timestamps[timestamps.length - 1]! <= cutoff)
        windows.delete(key);
    }
  };
  // AI modified: expired counters must be reclaimed even when a client never returns.
  const cleanup = setInterval(() => {
    sweepExpired(Date.now() - configuration.windowMs);
  }, configuration.windowMs).unref();
  const handle: RequestHandler = (request, response, next) => {
    // Express route matching is case-insensitive and accepts a trailing slash.
    const path = request.path.toLowerCase().replace(/\/$/, '');
    if (
      !path.startsWith('/api/') ||
      !['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)
    )
      return next();
    const group =
      request.method === 'POST' &&
      [
        '/api/auth/login',
        '/api/auth/verify-password',
        '/api/auth/recover',
        '/api/auth/recovery-code',
        '/api/auth/authenticator',
      ].includes(path)
        ? 'loginMax'
        : request.method === 'POST' && path === '/api/files/upload'
          ? 'uploadMax'
          : 'writeMax';
    const limit = configuration[group];
    const key = `${group}:${request.ip ?? request.socket.remoteAddress}`;
    const now = Date.now();
    const cutoff = now - configuration.windowMs;
    let timestamps = windows.get(key);
    if (!timestamps) {
      if (windows.size >= maxKeys) {
        sweepExpired(cutoff);
        while (windows.size >= maxKeys) {
          const oldestKey = windows.keys().next().value;
          if (oldestKey === undefined) break;
          windows.delete(oldestKey);
        }
      }
      timestamps = [];
      windows.set(key, timestamps);
    } else {
      // Refresh LRU position so active clients are not evicted before idle ones.
      windows.delete(key);
      windows.set(key, timestamps);
    }
    // AI modified: count only accepted writes within the trailing window, even across a bucket boundary.
    let expired = 0;
    while (expired < timestamps.length && timestamps[expired]! <= cutoff)
      expired++;
    if (expired) timestamps.splice(0, expired);
    response.setHeader('X-RateLimit-Limit', limit);
    if (timestamps.length >= limit) {
      response.setHeader('X-RateLimit-Remaining', 0);
      response.setHeader(
        'Retry-After',
        Math.ceil((timestamps[0]! + configuration.windowMs - now) / 1000),
      );
      response.status(429).json({
        statusCode: 429,
        code: ERROR_CODES.RATE_LIMITED,
        message: '请求过于频繁，请稍后再试',
        requestId: response.getHeader('X-Request-Id'),
      });
      return;
    }
    timestamps.push(now);
    response.setHeader('X-RateLimit-Remaining', limit - timestamps.length);
    return next();
  };
  return {
    handle,
    close: () => {
      clearInterval(cleanup);
      windows.clear();
    },
  };
}

import type { NestExpressApplication } from '@nestjs/platform-express';
import { trackAiRun } from '../common/ai-audit.js';
import { registerImportBodyLimit } from '../common/import-body-limit.js';
import { createWriteRateLimiter } from '../common/rate-limit.middleware.js';
import { securityHeaders } from '../common/security-headers.middleware.js';
import type { HttpConfiguration } from '../config/configuration.js';
import { registerRequestLogging } from '../logging/request-logging.middleware.js';

export function setupHttp(
  app: NestExpressApplication,
  configuration: HttpConfiguration,
): void {
  // AI modified: attach request IDs and security headers before a limiter or body parser can reject a request.
  app.disable('x-powered-by');
  app.set('trust proxy', configuration.http.trustProxy);
  registerRequestLogging(app);
  app.use(securityHeaders);
  if (configuration.ai.enabled) app.use(trackAiRun);
  if (configuration.rateLimit.enabled) {
    const limiter = createWriteRateLimiter(configuration.rateLimit);
    app.use(limiter.handle);
    app.getHttpServer().once('close', limiter.close);
  }
  registerImportBodyLimit(app);
}

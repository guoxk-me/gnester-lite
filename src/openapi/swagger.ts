import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule, getSchemaPath } from '@nestjs/swagger';
import { SESSION_COOKIE_NAME } from '../common/tokens.js';
import type { RuntimeMode } from '../config/configuration.js';
import {
  AppErrorResponseDto,
  GenericErrorResponseDto,
  SessionPayloadDto,
} from './openapi.dto.js';

export function createOpenApiDocument(app: INestApplication) {
  const metadata = new DocumentBuilder()
    .setTitle('Gnester Lite API')
    .setVersion('1.0.0')
    .addCookieAuth(
      SESSION_COOKIE_NAME,
      { type: 'apiKey', in: 'cookie' },
      'session',
    )
    .addApiKey(
      { type: 'apiKey', in: 'header', name: 'X-Auth-Context' },
      'authContext',
    )
    .addSecurityRequirements({ session: [], authContext: [] })
    .addGlobalResponse({ status: 500, type: GenericErrorResponseDto })
    .build();
  const document = SwaggerModule.createDocument(app, metadata, {
    extraModels: [SessionPayloadDto, AppErrorResponseDto],
  });
  document.components ??= {};
  const responses = (document.components.responses ??= {});
  // AI modified: describe the write middleware once; account lockouts share HTTP 429 but omit Retry-After.
  for (const [name, codes] of Object.entries({
    WriteRateLimited: ['RATE_LIMITED'],
    LoginRateLimited: ['RATE_LIMITED', 'LOGIN_RETRY_LATER'],
  })) {
    responses[name] = {
      description:
        codes.length === 1
          ? 'Write request limit reached.'
          : 'Login request limit reached or account temporarily locked.',
      headers: {
        'Retry-After': {
          required: codes.length === 1,
          description:
            'Seconds to wait when the request limiter returns RATE_LIMITED.',
          schema: { type: 'integer', minimum: 1 },
        },
      },
      content: {
        'application/json': {
          schema: {
            allOf: [
              { $ref: getSchemaPath(AppErrorResponseDto) },
              {
                type: 'object',
                properties: { code: { type: 'string', enum: codes } },
              },
            ],
          },
        },
      },
    };
  }
  for (const [path, routes] of Object.entries(document.paths)) {
    if (!path.startsWith('/api/')) continue;
    for (const method of ['post', 'put', 'patch', 'delete'] as const) {
      const operation = routes[method];
      if (operation) {
        const name =
          method === 'post' &&
          ['/api/auth/login', '/api/auth/verify-password'].includes(path)
            ? 'LoginRateLimited'
            : 'WriteRateLimited';
        operation.responses['429'] = { $ref: '#/components/responses/' + name };
      }
    }
  }
  return document;
}

export function setupSwagger(app: INestApplication, mode: RuntimeMode): void {
  // AI modified: the UI and both raw documents share the same environment boundary.
  if (mode === 'production') return;
  SwaggerModule.setup('docs', app, () => createOpenApiDocument(app));
}

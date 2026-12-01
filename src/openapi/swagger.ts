import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { SESSION_COOKIE_NAME } from '../common/tokens.js';
import type { RuntimeMode } from '../config/configuration.js';
import { GenericErrorResponseDto, SessionPayloadDto } from './openapi.dto.js';

export function createOpenApiDocument(app: INestApplication) {
  const metadata = new DocumentBuilder()
    .setTitle('Gnester Lite API')
    .setVersion('0.1.0')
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
  return SwaggerModule.createDocument(app, metadata, {
    extraModels: [SessionPayloadDto],
  });
}

export function setupSwagger(app: INestApplication, mode: RuntimeMode): void {
  // AI modified: the UI and both raw documents share the same environment boundary.
  if (mode === 'production') return;
  SwaggerModule.setup('docs', app, () => createOpenApiDocument(app));
}

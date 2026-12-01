import { ApiTags } from '@nestjs/swagger';
import {
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Response } from 'express';
import { SuperAdminOnly } from '../../common/auth-decorators.js';
import { formatClearedSessionCookie } from '../../common/tokens.js';
import type { HttpConfiguration } from '../../config/configuration.js';
import { IdentityService } from './identity.service.js';
import type { AuthenticatedRequest } from './identity.types.js';

function parsePositiveInt(
  raw: string | undefined,
  fallback: number,
  max: number,
): number {
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1) return fallback;
  return Math.min(parsed, max);
}

@SuperAdminOnly()
@ApiTags('sessions')
@Controller('api/sessions')
export class AdminSessionsController {
  constructor(
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Inject(ConfigService)
    private readonly config: ConfigService<HttpConfiguration, true>,
  ) {}

  @Get()
  async list(
    @Req() request: AuthenticatedRequest,
    @Query('keyword') keyword?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    const result = await this.identity.listAdminSessions(request.principal!, {
      keyword,
      page: parsePositiveInt(page, 1, 10_000),
      pageSize: parsePositiveInt(pageSize, 20, 100),
    });
    return { data: result };
  }

  @Delete(':id')
  async revoke(
    @Param('id') id: string,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.identity.revokeAdminSession(request.principal!, id);
    if (id === request.principal!.session.id) {
      response.setHeader(
        'Set-Cookie',
        formatClearedSessionCookie(
          this.config.get('mode', { infer: true }) === 'production',
        ),
      );
    }
    return { data: { revoked: true } };
  }
}

import { ApiData } from '../../openapi/admin-response.js';
import { AdminSessionDto } from '../../openapi/sessions.dto.js';
import { ApiQuery, ApiTags } from '@nestjs/swagger';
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
import { UsersAdminService } from './users-admin.service.js';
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
    @Inject(UsersAdminService) private readonly usersAdmin: UsersAdminService,
    @Inject(ConfigService)
    private readonly config: ConfigService<HttpConfiguration, true>,
  ) {}

  @Get()
  @ApiData(AdminSessionDto, 200, 'page')
  @ApiQuery({ name: 'keyword', required: false, type: String })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'pageSize', required: false, type: Number })
  async list(
    @Req() request: AuthenticatedRequest,
    @Query('keyword') keyword?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    const result = await this.usersAdmin.listAdminSessions(request.principal!, {
      keyword,
      page: parsePositiveInt(page, 1, 10_000),
      pageSize: parsePositiveInt(pageSize, 20, 100),
    });
    return { data: result };
  }

  @Delete(':id')
  @ApiData({
    type: 'object',
    required: ['revoked'],
    properties: { revoked: { type: 'boolean' } },
  })
  async revoke(
    @Param('id') id: string,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.usersAdmin.revokeAdminSession(request.principal!, id);
    if (id === request.principal!.session.id) {
      response.setHeader(
        'Set-Cookie',
        formatClearedSessionCookie(
          this.config.get('http', { infer: true }).cookieSecure,
        ),
      );
    }
    return { data: { revoked: true } };
  }
}

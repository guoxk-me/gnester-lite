import {
  keywordPageSchema,
  type KeywordPage,
} from '../../common/request-fields.js';
import { schemaPipe } from '../../common/schema-validation.pipe.js';
import {
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  Query,
  Res,
} from '@nestjs/common';
import { getConfigToken } from '@nestjs/config';
import { ApiQuery, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { SuperAdminOnly } from '../../common/auth-decorators.js';
import { ParseUuidParamPipe } from '../../common/parse-uuid-param.pipe.js';
import { formatClearedSessionCookie } from '../../common/tokens.js';
import type { HttpConfiguration } from '../../config/configuration.js';
import { ApiPagination, ApiData } from '../../openapi/admin-response.js';
import { AdminSessionDto } from './sessions.dto.js';
import { CurrentPrincipal } from '../identity/identity-param.decorators.js';
import type { AuthenticatedPrincipal } from '../identity/identity.types.js';
import { SessionsAdminService } from '../identity/sessions-admin.service.js';

@SuperAdminOnly()
@ApiTags('sessions')
@Controller('api/sessions')
export class AdminSessionsController {
  constructor(
    @Inject(SessionsAdminService)
    private readonly sessionsAdmin: SessionsAdminService,
    @Inject(getConfigToken('http'))
    private readonly http: HttpConfiguration['http'],
  ) {}

  @Get()
  @ApiData(AdminSessionDto, 200, 'page')
  @ApiPagination()
  @ApiQuery({ name: 'keyword', required: false, type: String })
  async list(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query(schemaPipe(keywordPageSchema)) query: KeywordPage,
  ) {
    return {
      data: await this.sessionsAdmin.listAdminSessions(principal, query),
    };
  }

  @Delete(':id')
  @ApiData({
    type: 'object',
    required: ['revoked'],
    properties: { revoked: { type: 'boolean' } },
  })
  async revoke(
    @Param('id', ParseUuidParamPipe) id: string,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.sessionsAdmin.revokeAdminSession(principal, id);
    if (id === principal.session.id) {
      response.setHeader(
        'Set-Cookie',
        formatClearedSessionCookie(this.http.cookieSecure),
      );
    }
    return { data: { revoked: true } };
  }
}

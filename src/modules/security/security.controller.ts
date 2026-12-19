import {
  failedLoginsSchema,
  type FailedLoginFilters,
} from './security.schemas.js';
import { schemaPipe } from '../../common/schema-validation.pipe.js';
import { Controller, Get, Inject, Param, Post, Query } from '@nestjs/common';
import { ApiQuery, ApiTags } from '@nestjs/swagger';
import {
  RequirePermission,
  SkipSessionActivity,
  SuperAdminOnly,
} from '../../common/auth-decorators.js';
import { ParseUuidParamPipe } from '../../common/parse-uuid-param.pipe.js';
import { ApiData } from '../../openapi/admin-response.js';
import { AuditLogDto } from '../audit/audit.dto.js';
import { LoginSecurityDto } from './security.dto.js';
import { AuditAdminService } from '../identity/audit-admin.service.js';
import { LoginSecurityService } from '../identity/login-security.service.js';
import { CurrentPrincipal } from '../identity/identity-param.decorators.js';
import type { AuthenticatedPrincipal } from '../identity/identity.types.js';

@ApiTags('security')
@Controller('api/security')
export class SecurityController {
  constructor(
    @Inject(AuditAdminService) private readonly audit: AuditAdminService,
    @Inject(LoginSecurityService)
    private readonly security: LoginSecurityService,
  ) {}

  @RequirePermission('read', 'AuditLog')
  // AI modified: polling the overview must not renew an unattended session.
  @SkipSessionActivity()
  @Get('login-overview')
  @ApiData(LoginSecurityDto)
  async overview(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    return {
      data: await this.security.loginSecurityOverview(principal),
    };
  }

  @RequirePermission('read', 'AuditLog')
  @Get('failed-logins')
  @ApiData(AuditLogDto, 200, 'page')
  @ApiQuery({ name: 'keyword', required: false, type: String })
  @ApiQuery({ name: 'ipAddress', required: false, type: String })
  @ApiQuery({ name: 'reason', required: false, type: String })
  @ApiQuery({ name: 'dateFrom', required: false, type: String })
  @ApiQuery({ name: 'dateTo', required: false, type: String })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'pageSize', required: false, type: Number })
  async failures(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query(schemaPipe(failedLoginsSchema)) query: FailedLoginFilters,
  ) {
    return {
      data: await this.audit.listAuditLogs(
        {
          ...query,
          actions: [
            'auth.login',
            'auth.unlock_screen',
            'auth.security_verification',
          ],
          status: 'failure',
        },
        principal,
      ),
    };
  }

  @SuperAdminOnly()
  @Post('login-locks/:id/unlock')
  @ApiData(
    {
      type: 'object',
      required: ['unlocked'],
      properties: { unlocked: { type: 'boolean' } },
    },
    201,
  )
  async unlock(
    @Param('id', ParseUuidParamPipe) id: string,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    return {
      data: await this.security.unlockLoginAccount(id, principal),
    };
  }
}

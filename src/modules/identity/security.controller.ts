import { ApiData } from '../../openapi/admin-response.js';
import { AuditLogDto, LoginSecurityDto } from '../../openapi/governance.dto.js';
import {
  Controller,
  Get,
  Post,
  Inject,
  Param,
  Query,
  Req,
  ParseUUIDPipe,
} from '@nestjs/common';
import { ApiQuery, ApiTags } from '@nestjs/swagger';
import {
  RequirePermission,
  SuperAdminOnly,
  SkipSessionActivity,
} from '../../common/auth-decorators.js';
import { GovernanceService } from './governance.service.js';
import type { AuthenticatedRequest } from './identity.types.js';
@ApiTags('security')
@Controller('api/security')
export class SecurityController {
  constructor(
    @Inject(GovernanceService) private readonly governance: GovernanceService,
  ) {}
  @RequirePermission('read', 'AuditLog')
  // AI modified: polling the overview must not renew an unattended session.
  @SkipSessionActivity()
  @Get('login-overview')
  @ApiData(LoginSecurityDto)
  async overview(@Req() request: AuthenticatedRequest) {
    return {
      data: await this.governance.loginSecurityOverview(request.principal!),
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
    @Req() request: AuthenticatedRequest,
    @Query() query: Record<string, string>,
  ) {
    const page = Number(query.page),
      pageSize = Number(query.pageSize);
    return {
      data: await this.governance.listAuditLogs(
        {
          actions: ['auth.login', 'auth.unlock_screen'],
          status: 'failure',
          keyword: query.keyword,
          ipAddress: query.ipAddress,
          reason: query.reason,
          dateFrom: query.dateFrom,
          dateTo: query.dateTo,
          page:
            Number.isSafeInteger(page) && page > 0 ? Math.min(page, 10000) : 1,
          pageSize:
            Number.isSafeInteger(pageSize) && pageSize > 0
              ? Math.min(pageSize, 100)
              : 20,
        },
        request.principal!,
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
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return {
      data: await this.governance.unlockLoginAccount(id, request.principal!),
    };
  }
}

import { parsePagination } from '../../common/request-parsers.js';
import type { Response } from 'express';
import { ApiData } from '../../openapi/admin-response.js';
import { AuditLogDto } from '../../openapi/governance.dto.js';
import type { AuthenticatedPrincipal } from './identity.types.js';
import { CurrentPrincipal } from './identity-param.decorators.js';
import { ApiOkResponse, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Controller, Get, Inject, Query, Res } from '@nestjs/common';
import { RequirePermission } from '../../common/auth-decorators.js';
import type { AuditStatus } from '../audit/audit.types.js';
import { GovernanceService } from './governance.service.js';

@RequirePermission('read', 'AuditLog')
@ApiTags('audit-logs')
@Controller('api/audit-logs')
export class AuditLogsController {
  constructor(
    @Inject(GovernanceService) private readonly governance: GovernanceService,
  ) {}

  @Get()
  @ApiData(AuditLogDto, 200, 'page')
  @ApiQuery({ name: 'keyword', required: false, type: String })
  @ApiQuery({ name: 'action', required: false, type: String })
  @ApiQuery({ name: 'status', required: false, type: String })
  @ApiQuery({ name: 'dateFrom', required: false, type: String })
  @ApiQuery({ name: 'dateTo', required: false, type: String })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'pageSize', required: false, type: Number })
  async list(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query('keyword') keyword?: string,
    @Query('action') action?: string,
    @Query('status') status?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    const parsedStatus: AuditStatus | undefined =
      status === 'success' || status === 'failure' ? status : undefined;
    const result = await this.governance.listAuditLogs(
      {
        keyword,
        action,
        status: parsedStatus,
        dateFrom,
        dateTo,
        ...parsePagination({ page, pageSize }),
      },
      principal,
    );
    return { data: result };
  }
  @ApiQuery({ name: 'keyword', required: false, type: String })
  @ApiQuery({ name: 'action', required: false, type: String })
  @ApiQuery({ name: 'status', required: false, type: String })
  @ApiQuery({ name: 'dateFrom', required: false, type: String })
  @ApiQuery({ name: 'dateTo', required: false, type: String })
  @ApiOkResponse({
    content: { 'text/csv': { schema: { type: 'string' } } },
    headers: {
      'X-Export-Truncated': {
        description:
          'True when additional matching rows exceed the 5000-row limit',
        schema: { type: 'boolean' },
      },
    },
  })
  @Get('export')
  async exportCsv(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Res({ passthrough: true }) response: Response,
    @Query('keyword') keyword?: string,
    @Query('action') action?: string,
    @Query('status') status?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) {
    const exported = await this.governance.exportAuditLogs(
      {
        keyword,
        action,
        status:
          status === 'success' || status === 'failure' ? status : undefined,
        dateFrom,
        dateTo,
      },
      principal,
    );
    response.setHeader('Content-Type', 'text/csv; charset=utf-8');
    response.setHeader(
      'Content-Disposition',
      'attachment; filename="audit-logs.csv"',
    );
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('X-Export-Truncated', String(exported.truncated));
    return exported.csv;
  }
}

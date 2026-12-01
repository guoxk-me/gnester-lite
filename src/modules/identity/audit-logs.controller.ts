import { ApiTags } from '@nestjs/swagger';
import { Controller, Get, Inject, Query } from '@nestjs/common';
import { RequirePermission } from '../../common/auth-decorators.js';
import type { AuditStatus } from '../audit/audit.types.js';
import { IdentityService } from './identity.service.js';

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

@RequirePermission('read', 'AuditLog')
@ApiTags('audit-logs')
@Controller('api/audit-logs')
export class AuditLogsController {
  constructor(
    @Inject(IdentityService) private readonly identity: IdentityService,
  ) {}

  @Get()
  async list(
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
    const result = await this.identity.listAuditLogs({
      keyword,
      action,
      status: parsedStatus,
      dateFrom,
      dateTo,
      page: parsePositiveInt(page, 1, 10_000),
      pageSize: parsePositiveInt(pageSize, 20, 100),
    });
    return { data: result };
  }
}

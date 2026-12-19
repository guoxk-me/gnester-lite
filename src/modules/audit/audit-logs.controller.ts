import {
  auditFiltersSchema,
  type AuditFilters,
  auditListSchema,
  type AuditListFilters,
} from './audit.schemas.js';
import { schemaPipe } from '../../common/schema-validation.pipe.js';
import type { Response } from 'express';
import { ApiPagination, ApiData } from '../../openapi/admin-response.js';
import { AuditLogDto } from './audit.dto.js';
import type { AuthenticatedPrincipal } from '../identity/identity.types.js';
import { CurrentPrincipal } from '../identity/identity-param.decorators.js';
import { ApiOkResponse, ApiQuery, ApiTags } from '@nestjs/swagger';
import {
  applyDecorators,
  Controller,
  Get,
  Inject,
  Query,
  Res,
} from '@nestjs/common';
import { RequirePermission } from '../../common/auth-decorators.js';
import { AuditAdminService } from '../identity/audit-admin.service.js';

// AI modified: document the same filters for the paginated list and CSV export.
function ApiAuditFilters() {
  return applyDecorators(
    ApiQuery({ name: 'keyword', required: false, type: String }),
    ApiQuery({ name: 'action', required: false, type: String }),
    ApiQuery({ name: 'status', required: false, type: String }),
    ApiQuery({ name: 'dateFrom', required: false, type: String }),
    ApiQuery({ name: 'dateTo', required: false, type: String }),
  );
}

@RequirePermission('read', 'AuditLog')
@ApiTags('audit-logs')
@Controller('api/audit-logs')
export class AuditLogsController {
  constructor(
    @Inject(AuditAdminService) private readonly audit: AuditAdminService,
  ) {}

  @Get()
  @ApiData(AuditLogDto, 200, 'page')
  @ApiPagination()
  @ApiAuditFilters()
  async list(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query(schemaPipe(auditListSchema)) query: AuditListFilters,
  ) {
    return { data: await this.audit.listAuditLogs(query, principal) };
  }
  @ApiAuditFilters()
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
    @Query(schemaPipe(auditFiltersSchema)) query: AuditFilters,
  ) {
    const exported = await this.audit.exportAuditLogs(query, principal);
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

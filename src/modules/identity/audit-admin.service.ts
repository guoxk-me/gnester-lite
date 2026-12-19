import { Inject, Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type {
  AuditLogListQuery,
  AuditLogListResult,
} from '../audit/audit.types.js';
import type { AuthenticatedPrincipal } from './identity.types.js';
import { DataScopeService } from './data-scope.service.js';

// AI modified: apply the same actor scope to audit browsing and export.
@Injectable()
export class AuditAdminService {
  constructor(
    @Inject(DataScopeService) private readonly dataScope: DataScopeService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async listAuditLogs(
    query: AuditLogListQuery,
    actor: AuthenticatedPrincipal,
  ): Promise<AuditLogListResult> {
    return this.audit.listLogs({
      ...query,
      actorIds: (await this.dataScope.resolveDataScope(actor)).userIds,
    });
  }
  async exportAuditLogs(
    filters: Pick<
      AuditLogListQuery,
      'keyword' | 'action' | 'status' | 'dateFrom' | 'dateTo'
    >,
    actor: AuthenticatedPrincipal,
  ) {
    const limit = 5000;
    const scope = await this.dataScope.resolveDataScope(actor);
    const records = await this.audit.exportLogs(
      { ...filters, actorIds: scope.userIds },
      limit + 1,
    );
    const truncated = records.length > limit;
    if (truncated) records.pop();
    const columns = [
      'id',
      'createdAt',
      'action',
      'status',
      'actorUserId',
      'actorUsername',
      'actorDisplayName',
      'targetType',
      'targetId',
      'targetLabel',
      'ipAddress',
      'userAgent',
      'detail',
    ] as const;
    const rows = records.map((log) =>
      columns
        .map((column) => {
          const field = log[column];
          const text =
            typeof field === 'object' && field
              ? JSON.stringify(field)
              : (field ?? '');
          // AI modified: quote every cell and neutralize spreadsheet formulas, including leading whitespace.
          const safe = /^\s*[=+@-]|^[\t\r\n]/u.test(text) ? "'" + text : text;
          return '"' + safe.replaceAll('"', '""') + '"';
        })
        .join(','),
    );
    await this.audit.record({
      actorUserId: actor.user.id,
      actorUsername: actor.user.username,
      actorDisplayName: actor.user.displayName,
      action: 'audit.exported',
      targetType: 'audit_log',
      status: 'success',
      ipAddress: actor.session.ipAddress,
      userAgent: actor.session.userAgent,
      detail: { records: records.length, truncated },
    });
    return {
      csv: '\uFEFF' + [columns.join(','), ...rows].join('\r\n') + '\r\n',
      truncated,
    };
  }
}

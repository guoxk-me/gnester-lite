import { Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppError } from '../../common/app-error.js';
import { AccessService } from '../access/access.service.js';
import { AuditService } from '../audit/audit.service.js';
import type {
  AuditLogListQuery,
  AuditLogListResult,
} from '../audit/audit.types.js';
import { SettingsService } from '../settings/settings.service.js';
import { siteDefaults, securityDefaults } from '../settings/settings.types.js';
import { SessionsService } from '../sessions/sessions.service.js';
import { UsersService } from '../users/users.service.js';
import type { AuthenticatedPrincipal } from './identity.types.js';
import { DataScopeService } from './data-scope.service.js';
import { FilesAdminService } from './files-admin.service.js';

@Injectable()
export class GovernanceService {
  constructor(
    @Inject(AccessService) private readonly access: AccessService,
    @Inject(DataScopeService) private readonly dataScope: DataScopeService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(SessionsService) private readonly sessions: SessionsService,
    @Inject(FilesAdminService) private readonly fileAdmin: FilesAdminService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(DataSource) private readonly dataSource: DataSource,
    @Inject(UsersService) private readonly users: UsersService,
  ) {}

  async dashboardOverview(principal: AuthenticatedPrincipal, days: 7 | 30) {
    // AI modified: derive scope from the authenticated principal, including the SQL predicate.
    const global =
      this.access.hasPermission(principal.role, 'read', 'AuditLog') &&
      (await this.dataScope.resolveDataScope(principal)).mode === 'all';
    const activity = await this.audit.activityOverview(
      days,
      global ? null : principal.user.id,
    );
    const [roleDistribution, devices] = await Promise.all([
      global ? this.access.roleDistribution() : [],
      global
        ? []
        : this.sessions.listUserSessions(
            principal.user.id,
            principal.session.id,
          ),
    ]);
    const counts = new Map<string, number>();
    for (const session of devices) {
      const category = /mobile|android|iphone|ipad/i.test(session.userAgent)
        ? 'mobile'
        : 'desktop';
      counts.set(category, (counts.get(category) ?? 0) + 1);
    }
    return {
      scope: global ? 'global' : 'personal',
      ...activity,
      roleDistribution,
      deviceDistribution: Array.from(counts, ([category, count]) => ({
        category,
        count,
      })),
    };
  }

  private settingsDefaults() {
    return {
      site: siteDefaults,
      security: securityDefaults,
      upload: this.fileAdmin.defaultUploadPolicy(),
    };
  }

  async publicSite() {
    const [site, upload] = await Promise.all([
      this.settings.publicSite(),
      this.fileAdmin.uploadPolicy(),
    ]);
    // AI modified: the file picker reads only the effective, non-secret upload limits.
    return { ...site, upload };
  }

  async systemSettings() {
    const defaults = this.settingsDefaults();
    return { settings: await this.settings.read(defaults), defaults };
  }

  async saveSettings(input: unknown, principal: AuthenticatedPrincipal) {
    const defaults = this.settingsDefaults();
    return this.dataSource.transaction(async (manager) => {
      const settings = await this.settings.save(
        input,
        defaults,
        principal.user.id,
        manager,
      );
      await this.audit.record(
        {
          actorUserId: principal.user.id,
          actorUsername: principal.user.username,
          action: 'settings.update',
          status: 'success',
          targetType: 'settings',
        },
        manager,
      );
      return { settings, defaults };
    });
  }

  async loginSecurityOverview(actor: AuthenticatedPrincipal) {
    const security = await this.settings.security();
    return this.audit.loginSecurityOverview(
      security.maxLoginFailures,
      new Date(),
      (await this.dataScope.resolveDataScope(actor)).userIds,
    );
  }

  async unlockLoginAccount(id: string, actor: AuthenticatedPrincipal) {
    const user = await this.users.findById(id);
    if (!user)
      throw new AppError({
        status: 404,
        code: 'USER_NOT_FOUND',
        message: '用户不存在',
      });
    await this.audit.record({
      action: 'admin.login_unlocked',
      actorUserId: actor.user.id,
      actorUsername: actor.user.username,
      actorDisplayName: actor.user.displayName,
      targetType: 'user',
      targetId: user.id,
      targetLabel: user.username,
      status: 'success',
      ipAddress: actor.session.ipAddress,
    });
    return { unlocked: true };
  }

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

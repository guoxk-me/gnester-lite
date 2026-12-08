import { ERROR_CODES } from '../../common/error-codes.js';
import { cpus, freemem, loadavg, totalmem } from 'node:os';
import { performance } from 'node:perf_hooks';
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
import { DepartmentsService } from '../departments/departments.service.js';
import { FilesService } from '../files/files.service.js';
import { FilesAdminService } from './files-admin.service.js';

@Injectable()
export class GovernanceService {
  constructor(
    @Inject(DepartmentsService)
    private readonly departments: DepartmentsService,
    @Inject(FilesService) private readonly files: FilesService,
    @Inject(AccessService) private readonly access: AccessService,
    @Inject(DataScopeService) private readonly dataScope: DataScopeService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(SessionsService) private readonly sessions: SessionsService,
    @Inject(FilesAdminService) private readonly fileAdmin: FilesAdminService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(DataSource) private readonly dataSource: DataSource,
    @Inject(UsersService) private readonly users: UsersService,
  ) {}

  private monitorSnapshot?: ReturnType<
    GovernanceService['captureSystemMonitor']
  >;
  private monitorExpiresAt = 0;

  systemMonitor() {
    // AI modified: administrators share an in-flight snapshot, then reuse it for three seconds.
    if (!this.monitorSnapshot || performance.now() >= this.monitorExpiresAt) {
      this.monitorExpiresAt = Infinity;
      this.monitorSnapshot = this.captureSystemMonitor().then(
        (snapshot) => {
          this.monitorExpiresAt = performance.now() + 3000;
          return snapshot;
        },
        (error) => {
          this.monitorSnapshot = undefined;
          throw error;
        },
      );
    }
    return this.monitorSnapshot;
  }

  private async captureSystemMonitor() {
    // AI modified: keep the counters on one connection while each module owns its table semantics.
    const database = await this.dataSource.transaction(async (manager) => {
      const start = performance.now();
      const [statistics] = await manager.query<
        [
          {
            version: string;
            databaseSizeBytes: number;
            activeConnections: number;
          },
        ]
      >(
        `SELECT current_setting('server_version') AS version,
              pg_database_size(current_database())::double precision AS "databaseSizeBytes",
              count(*)::int AS "activeConnections"
         FROM pg_stat_activity WHERE datname = current_database() AND state = 'active' AND backend_type = 'client backend'`,
      );
      const latencyMs = Math.round((performance.now() - start) * 100) / 100;
      return {
        status: 'up' as const,
        latencyMs,
        ...statistics,
        tables: {
          users: await this.users.countUsers(manager),
          roles: await this.access.countRoles(manager),
          activeSessions: await this.sessions.countActiveSessions(manager),
          auditLogs: await this.audit.monitorLogCount(manager),
          storedFiles: await this.files.countStoredFiles(manager),
          departments: await this.departments.countDepartments(manager),
        },
      };
    });
    const upload = await this.fileAdmin.uploadPolicy();
    const memory = process.memoryUsage();
    return {
      capturedAt: new Date().toISOString(),
      runtime: {
        nodeVersion: process.version,
        platform: process.platform,
        arch: process.arch,
        pid: process.pid,
        uptimeSeconds: Math.floor(process.uptime()),
      },
      memory: {
        rssBytes: memory.rss,
        heapUsedBytes: memory.heapUsed,
        heapTotalBytes: memory.heapTotal,
        systemTotalBytes: totalmem(),
        systemFreeBytes: freemem(),
      },
      cpu: { cores: cpus().length, loadAverage: loadavg() },
      database,
      storage: {
        driver: this.files.storageDriver,
        maxFileSizeMb: upload.maxFileSizeMb,
      },
    };
  }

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

  async saveSettings(
    input: unknown,
    principal: AuthenticatedPrincipal,
    partial = false,
  ) {
    const defaults = this.settingsDefaults();
    return this.dataSource.transaction(async (manager) => {
      const settings = await this.settings.save(
        input,
        defaults,
        principal.user.id,
        manager,
        partial,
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
        code: ERROR_CODES.USER_NOT_FOUND,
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

import { cpus, freemem, loadavg, totalmem } from 'node:os';
import { performance } from 'node:perf_hooks';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AccessService } from '../access/access.service.js';
import { AuditService } from '../audit/audit.service.js';
import { SessionsService } from '../sessions/sessions.service.js';
import { UsersService } from '../users/users.service.js';
import { DepartmentsService } from '../departments/departments.service.js';
import { FilesService } from '../files/files.service.js';
import { FilesAdminService } from './files-admin.service.js';

// AI modified: share one short-lived snapshot across monitor requests.
@Injectable()
export class SystemMonitorService {
  constructor(
    @Inject(DepartmentsService)
    private readonly departments: DepartmentsService,
    @Inject(FilesService) private readonly files: FilesService,
    @Inject(AccessService) private readonly access: AccessService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(SessionsService) private readonly sessions: SessionsService,
    @Inject(FilesAdminService) private readonly fileAdmin: FilesAdminService,
    @Inject(DataSource) private readonly dataSource: DataSource,
    @Inject(UsersService) private readonly users: UsersService,
  ) {}

  private monitorSnapshot?: ReturnType<
    SystemMonitorService['captureSystemMonitor']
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
}

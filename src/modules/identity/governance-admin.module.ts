import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { DepartmentsModule } from '../departments/departments.module.js';
import { FilesModule } from '../files/files.module.js';
import { JobsModule } from '../jobs/jobs.module.js';
import { SessionsModule } from '../sessions/sessions.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { UsersModule } from '../users/users.module.js';
import { AuditLogsController } from './audit-logs.controller.js';
import { AuthCoreModule } from './auth-core.module.js';
import { DashboardController } from './dashboard.controller.js';
import { GovernanceService } from './governance.service.js';
import { JobsAdminService } from './jobs-admin.service.js';
import { JobsController } from './jobs.controller.js';
import { SecurityController } from './security.controller.js';
import { SettingsController } from './settings.controller.js';
import { SystemMonitorController } from './system-monitor.controller.js';
import { WorkspaceAdminModule } from './workspace-admin.module.js';

@Module({
  imports: [
    AuthCoreModule,
    WorkspaceAdminModule,
    AccessModule,
    AuditModule,
    DepartmentsModule,
    FilesModule,
    JobsModule,
    SessionsModule,
    SettingsModule,
    UsersModule,
  ],
  controllers: [
    AuditLogsController,
    DashboardController,
    JobsController,
    SecurityController,
    SettingsController,
    SystemMonitorController,
  ],
  providers: [GovernanceService, JobsAdminService],
  exports: [GovernanceService, JobsAdminService],
})
export class GovernanceAdminModule {}

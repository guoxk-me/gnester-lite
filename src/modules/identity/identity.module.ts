import { NotificationStreamService } from './notification-stream.service.js';
import { DataScopeService } from './data-scope.service.js';
import { AuthSessionService } from './auth-session.service.js';
import { UsersAdminService } from './users-admin.service.js';
import { RolesAdminService } from './roles-admin.service.js';
import { DepartmentsAdminService } from './departments-admin.service.js';
import { DictsAdminService } from './dicts-admin.service.js';
import { NotificationsAdminService } from './notifications-admin.service.js';
import { FilesAdminService } from './files-admin.service.js';
import { GovernanceService } from './governance.service.js';
import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AccessModule } from '../access/access.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { DepartmentsModule } from '../departments/departments.module.js';
import { DictsModule } from '../dicts/dicts.module.js';
import { FilesModule } from '../files/files.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { SessionsModule } from '../sessions/sessions.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { SecurityController } from './security.controller.js';
import { SystemMonitorController } from './system-monitor.controller.js';
import { DashboardController } from './dashboard.controller.js';
import { SettingsController } from './settings.controller.js';
import { UsersModule } from '../users/users.module.js';
import { AuditLogsController } from './audit-logs.controller.js';
import { AuthController } from './auth.controller.js';
import { DepartmentsController } from './departments.controller.js';
import { DictsController } from './dicts.controller.js';
import { FilesController } from './files.controller.js';
import { IdentityGuard } from './identity.guard.js';
import { IdentityService } from './identity.service.js';
import { NotificationsController } from './notifications.controller.js';
import { RolesController } from './roles.controller.js';
import { AdminSessionsController } from './sessions.controller.js';
import { UsersController } from './users.controller.js';

import { JobsModule } from '../jobs/jobs.module.js';
import { JobsController } from './jobs.controller.js';
import { JobsAdminService } from './jobs-admin.service.js';
@Module({
  imports: [
    JobsModule,
    AccessModule,
    AuditModule,
    DepartmentsModule,
    DictsModule,
    FilesModule,
    NotificationsModule,
    SettingsModule,
    UsersModule,
    SessionsModule,
  ],
  controllers: [
    JobsController,
    AuthController,
    SettingsController,
    DashboardController,
    SystemMonitorController,
    SecurityController,
    UsersController,
    RolesController,
    AdminSessionsController,
    AuditLogsController,
    DepartmentsController,
    DictsController,
    FilesController,
    NotificationsController,
  ],
  providers: [
    JobsAdminService,
    NotificationStreamService,
    DataScopeService,
    AuthSessionService,
    UsersAdminService,
    RolesAdminService,
    DepartmentsAdminService,
    DictsAdminService,
    NotificationsAdminService,
    FilesAdminService,
    GovernanceService,
    IdentityService,
    {
      provide: APP_GUARD,
      useClass: IdentityGuard,
    },
  ],
  exports: [IdentityService],
})
export class IdentityModule {}

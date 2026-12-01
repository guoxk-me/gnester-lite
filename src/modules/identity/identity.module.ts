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

@Module({
  imports: [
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
    AuthController,
    SettingsController,
    DashboardController,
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
    IdentityService,
    {
      provide: APP_GUARD,
      useClass: IdentityGuard,
    },
  ],
  exports: [IdentityService],
})
export class IdentityModule {}

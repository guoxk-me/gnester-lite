import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { DepartmentsModule } from '../departments/departments.module.js';
import { DictsModule } from '../dicts/dicts.module.js';
import { FilesModule } from '../files/files.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { UsersModule } from '../users/users.module.js';
import { AuthCoreModule } from './auth-core.module.js';
import { DictsAdminService } from './dicts-admin.service.js';
import { DictsController } from './dicts.controller.js';
import { FilesAdminService } from './files-admin.service.js';
import {
  ConfiguredFileUploadInterceptor,
  FilesController,
} from './files.controller.js';
import { NotificationStreamService } from './notification-stream.service.js';
import { NotificationsAdminService } from './notifications-admin.service.js';
import { NotificationsController } from './notifications.controller.js';

@Module({
  imports: [
    AuthCoreModule,
    AccessModule,
    AuditModule,
    DepartmentsModule,
    DictsModule,
    FilesModule,
    NotificationsModule,
    SettingsModule,
    UsersModule,
  ],
  controllers: [DictsController, FilesController, NotificationsController],
  providers: [
    DictsAdminService,
    FilesAdminService,
    ConfiguredFileUploadInterceptor,
    NotificationStreamService,
    NotificationsAdminService,
  ],
  exports: [DictsAdminService, FilesAdminService, NotificationsAdminService],
})
export class WorkspaceAdminModule {}

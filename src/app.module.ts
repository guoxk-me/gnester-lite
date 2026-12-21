import { Module, type DynamicModule, type Type } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { AiModule } from './modules/ai/ai.module.js';
import { AiStatusController } from './ai-status.controller.js';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { registerConfiguration } from './config/config.module.js';
import type { HttpConfiguration } from './config/configuration.js';
import type { Extension } from './config/extensions.config.js';
import { DatabaseModule } from './database/database.module.js';
import { HttpErrorFilter } from './logging/http-error.filter.js';
import type { LoggingRuntime } from './logging/logging.js';
import { LoggingModule } from './logging/logging.module.js';
import { HealthModule } from './health/health.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import {
  UsersModule,
  UsersImportModule,
} from './modules/users/users.module.js';
import { RolesModule } from './modules/roles/roles.module.js';
import { DepartmentsModule } from './modules/departments/departments.module.js';
import { SessionsModule } from './modules/sessions/sessions.module.js';
import { TasksModule } from './modules/tasks/tasks.module.js';
import {
  DictsModule,
  DictsImportModule,
} from './modules/dicts/dicts.module.js';
import {
  FilesModule,
  FileManagementModule,
} from './modules/files/files.module.js';
import { NotificationsModule } from './modules/notifications/notifications.module.js';
import { AuditModule } from './modules/audit/audit.module.js';
import { DashboardModule } from './modules/dashboard/dashboard.module.js';
import { JobsModule } from './modules/jobs/jobs.module.js';
import { SecurityModule } from './modules/security/security.module.js';
import { SettingsModule } from './modules/settings/settings.module.js';
import { SystemMonitorModule } from './modules/system-monitor/system-monitor.module.js';

// AI modified: only enabled modules register controllers, repositories and background workers.
const extensionModules = {
  ai: AiModule,
  departments: DepartmentsModule,
  tasks: TasksModule,
  dicts: DictsModule,
  notifications: NotificationsModule,
  dashboard: DashboardModule,
  jobs: JobsModule,
  'system-monitor': SystemMonitorModule,
  'file-management': FileManagementModule,
  imports: UsersImportModule,
} satisfies Record<Extension, Type>;

@Module({
  imports: [
    DatabaseModule,
    HealthModule,
    AuthModule,
    UsersModule,
    RolesModule,
    SessionsModule,
    FilesModule,
    AuditModule,
    SecurityModule,
    SettingsModule,
  ],
  controllers: [AppController, AiStatusController],
  providers: [AppService, { provide: APP_FILTER, useClass: HttpErrorFilter }],
})
export class AppModule {
  static register(
    configuration: HttpConfiguration,
    logging: LoggingRuntime,
  ): DynamicModule {
    const { extensions } = configuration;
    return {
      module: AppModule,
      imports: [
        registerConfiguration(configuration),
        LoggingModule.register(logging),
        ...extensions.map((name) => extensionModules[name]),
        // AI modified: enabling user imports alone must not pull dictionary management into core.
        ...(extensions.includes('dicts') && extensions.includes('imports')
          ? [DictsImportModule]
          : []),
      ],
    };
  }
}

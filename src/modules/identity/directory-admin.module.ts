import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { DepartmentsModule } from '../departments/departments.module.js';
import { SessionsModule } from '../sessions/sessions.module.js';
import { UsersModule } from '../users/users.module.js';
import { AuthCoreModule } from './auth-core.module.js';
import { DepartmentsAdminService } from './departments-admin.service.js';
import { DepartmentsController } from './departments.controller.js';
import { RolesAdminService } from './roles-admin.service.js';
import { RolesController } from './roles.controller.js';
import { AdminSessionsController } from './sessions.controller.js';
import { UsersAdminService } from './users-admin.service.js';
import { UsersController } from './users.controller.js';
import { WorkspaceAdminModule } from './workspace-admin.module.js';

@Module({
  imports: [
    AuthCoreModule,
    WorkspaceAdminModule,
    AccessModule,
    AuditModule,
    DepartmentsModule,
    SessionsModule,
    UsersModule,
  ],
  controllers: [
    UsersController,
    RolesController,
    DepartmentsController,
    AdminSessionsController,
  ],
  providers: [UsersAdminService, RolesAdminService, DepartmentsAdminService],
  exports: [UsersAdminService, RolesAdminService, DepartmentsAdminService],
})
export class DirectoryAdminModule {}

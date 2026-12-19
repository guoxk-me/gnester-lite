import { Module } from '@nestjs/common';
import { UsersDataModule } from './users-data.module.js';
import { AccessModule } from '../access/access.module.js';
import { SessionsDataModule } from '../sessions/sessions-data.module.js';
import { DepartmentsDataModule } from '../departments/departments-data.module.js';
import { AuditDataModule } from '../audit/audit-data.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { UsersAdminService } from '../identity/users-admin.service.js';
import { UsersImportService } from '../identity/users-import.service.js';
import { UsersImportController } from './users-import.controller.js';
import { UsersController } from './users.controller.js';

@Module({
  imports: [
    UsersDataModule,
    AccessModule,
    SessionsDataModule,
    DepartmentsDataModule,
    AuditDataModule,
    IdentityModule,
  ],
  controllers: [UsersController],
  providers: [UsersAdminService],
  exports: [UsersAdminService],
})
export class UsersModule {}

// AI modified: register batch imports separately so CRUD stays available without import routes.
@Module({
  imports: [UsersModule, AccessModule, DepartmentsDataModule, AuditDataModule],
  controllers: [UsersImportController],
  providers: [UsersImportService],
})
export class UsersImportModule {}

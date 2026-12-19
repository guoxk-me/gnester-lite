import { Module } from '@nestjs/common';
import { DepartmentsDataModule } from './departments-data.module.js';
import { UsersDataModule } from '../users/users-data.module.js';
import { UsersModule } from '../users/users.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { AuditDataModule } from '../audit/audit-data.module.js';
import { DepartmentsAdminService } from '../identity/departments-admin.service.js';
import { DepartmentsController } from './departments.controller.js';

@Module({
  imports: [
    DepartmentsDataModule,
    UsersDataModule,
    UsersModule,
    IdentityModule,
    AuditDataModule,
  ],
  controllers: [DepartmentsController],
  providers: [DepartmentsAdminService],
})
export class DepartmentsModule {}

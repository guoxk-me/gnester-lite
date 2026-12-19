import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.js';
import { AuditDataModule } from '../audit/audit-data.module.js';
import { UsersDataModule } from '../users/users-data.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { RolesAdminService } from '../identity/roles-admin.service.js';
import { RolesController } from './roles.controller.js';

@Module({
  imports: [AccessModule, AuditDataModule, UsersDataModule, IdentityModule],
  controllers: [RolesController],
  providers: [RolesAdminService],
})
export class RolesModule {}

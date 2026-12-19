import { Module } from '@nestjs/common';
import { AuditDataModule } from './audit-data.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { AuditAdminService } from '../identity/audit-admin.service.js';
import { AuditLogsController } from './audit-logs.controller.js';

@Module({
  imports: [AuditDataModule, IdentityModule],
  controllers: [AuditLogsController],
  providers: [AuditAdminService],
  exports: [AuditAdminService],
})
export class AuditModule {}

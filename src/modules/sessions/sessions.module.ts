import { Module } from '@nestjs/common';
import { UsersDataModule } from '../users/users-data.module.js';
import { AccessModule } from '../access/access.module.js';
import { SessionsDataModule } from './sessions-data.module.js';
import { AuditDataModule } from '../audit/audit-data.module.js';
import { SessionsAdminService } from '../identity/sessions-admin.service.js';
import { AdminSessionsController } from './sessions.controller.js';

@Module({
  imports: [UsersDataModule, AccessModule, SessionsDataModule, AuditDataModule],
  controllers: [AdminSessionsController],
  providers: [SessionsAdminService],
})
export class SessionsModule {}

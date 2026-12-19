import { UsersDataModule } from '../users/users-data.module.js';
import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/identity.module.js';
import { AuditDataModule } from '../audit/audit-data.module.js';
import { AccessModule } from '../access/access.module.js';
import { SessionsDataModule } from '../sessions/sessions-data.module.js';
import { DashboardService } from '../identity/dashboard.service.js';
import { DashboardController } from './dashboard.controller.js';

@Module({
  imports: [
    IdentityModule,
    AuditDataModule,
    AccessModule,
    SessionsDataModule,
    UsersDataModule,
  ],
  controllers: [DashboardController],
  providers: [DashboardService],
})
export class DashboardModule {}

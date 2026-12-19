import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.js';
import { SessionsDataModule } from '../sessions/sessions-data.module.js';
import { UsersDataModule } from '../users/users-data.module.js';
import { SuperAdminService } from './super-admin.service.js';

// AI modified: keep this dependency graph small enough to run as a standalone command.
@Module({
  imports: [AccessModule, UsersDataModule, SessionsDataModule],
  providers: [SuperAdminService],
  exports: [SuperAdminService],
})
export class SuperAdminModule {}

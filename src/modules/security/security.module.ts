import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { AuditDataModule } from '../audit/audit-data.module.js';
import { SettingsDataModule } from '../settings/settings-data.module.js';
import { UsersDataModule } from '../users/users-data.module.js';
import { LoginSecurityService } from '../identity/login-security.service.js';
import { SecurityController } from './security.controller.js';

@Module({
  imports: [
    AuditModule,
    IdentityModule,
    AuditDataModule,
    SettingsDataModule,
    UsersDataModule,
  ],
  controllers: [SecurityController],
  providers: [LoginSecurityService],
})
export class SecurityModule {}

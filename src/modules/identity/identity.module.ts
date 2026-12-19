import { Module } from '@nestjs/common';
import { APP_GUARD, APP_PIPE } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CompletedWrite } from '../../common/completed-write.entity.js';
import { AppSchemaValidationPipe } from '../../common/schema-validation.pipe.js';
import { AccessModule } from '../access/access.module.js';
import { AuditDataModule } from '../audit/audit-data.module.js';
import { DepartmentsDataModule } from '../departments/departments-data.module.js';
import { FilesDataModule } from '../files/files-data.module.js';
import { SessionsDataModule } from '../sessions/sessions-data.module.js';
import { SettingsDataModule } from '../settings/settings-data.module.js';
import { UsersDataModule } from '../users/users-data.module.js';
import { AccountFactor } from './account-factor.entity.js';
import { AuthSessionService } from './auth-session.service.js';
import { AccountSecurityService } from './account-security.service.js';
import { DataScopeService } from './data-scope.service.js';
import { IdentityGuard } from './identity.guard.js';

// AI modified: features share one guard and validation pipe without loading each other’s routes.
@Module({
  imports: [
    // AI modified: status and receipt lookups use local repositories. Protected writes stay in their transactions.
    TypeOrmModule.forFeature([AccountFactor, CompletedWrite]),
    AccessModule,
    AuditDataModule,
    DepartmentsDataModule,
    FilesDataModule,
    SessionsDataModule,
    SettingsDataModule,
    UsersDataModule,
  ],
  providers: [
    AccountSecurityService,
    AuthSessionService,
    DataScopeService,
    {
      provide: APP_GUARD,
      useClass: IdentityGuard,
    },
    {
      provide: APP_PIPE,
      useClass: AppSchemaValidationPipe,
    },
  ],
  exports: [AccountSecurityService, AuthSessionService, DataScopeService],
})
export class IdentityModule {}

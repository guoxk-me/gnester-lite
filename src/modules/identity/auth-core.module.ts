import { Module } from '@nestjs/common';
import { APP_GUARD, APP_PIPE } from '@nestjs/core';
import { AppSchemaValidationPipe } from '../../common/schema-validation.pipe.js';
import { AccessModule } from '../access/access.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { DepartmentsModule } from '../departments/departments.module.js';
import { FilesModule } from '../files/files.module.js';
import { SessionsModule } from '../sessions/sessions.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { UsersModule } from '../users/users.module.js';
import { AuthSessionService } from './auth-session.service.js';
import { AccountSecurityService } from './account-security.service.js';
import { AuthController } from './auth.controller.js';
import { DataScopeService } from './data-scope.service.js';
import { IdentityGuard } from './identity.guard.js';

@Module({
  imports: [
    AccessModule,
    AuditModule,
    DepartmentsModule,
    FilesModule,
    SessionsModule,
    SettingsModule,
    UsersModule,
  ],
  controllers: [AuthController],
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
  exports: [AuthSessionService, DataScopeService],
})
export class AuthCoreModule {}

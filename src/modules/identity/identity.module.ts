import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AccessModule } from '../access/access.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { SessionsModule } from '../sessions/sessions.module.js';
import { UsersModule } from '../users/users.module.js';
import { AuditLogsController } from './audit-logs.controller.js';
import { AuthController } from './auth.controller.js';
import { IdentityGuard } from './identity.guard.js';
import { IdentityService } from './identity.service.js';
import { RolesController } from './roles.controller.js';
import { AdminSessionsController } from './sessions.controller.js';
import { UsersController } from './users.controller.js';

@Module({
  imports: [AccessModule, AuditModule, UsersModule, SessionsModule],
  controllers: [
    AuthController,
    UsersController,
    RolesController,
    AdminSessionsController,
    AuditLogsController,
  ],
  providers: [
    IdentityService,
    {
      provide: APP_GUARD,
      useClass: IdentityGuard,
    },
  ],
  exports: [IdentityService],
})
export class IdentityModule {}

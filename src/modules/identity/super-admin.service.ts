import { Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppError } from '../../common/app-error.js';
import { ERROR_CODES } from '../../common/error-codes.js';
import {
  TEMP_PASSWORD_TTL_MS,
  generateTemporaryPassword,
  hashPassword,
} from '../../common/password.js';
import { AccessService } from '../access/access.service.js';
import { SessionsService } from '../sessions/sessions.service.js';
import { UsersService } from '../users/users.service.js';
import { AccountFactor } from './account-factor.entity.js';
import type { InitAdminResult, ResetPasswordResult } from './identity.types.js';

// AI modified: keep the existing transactions available without booting HTTP or worker providers.
@Injectable()
export class SuperAdminService {
  constructor(
    @Inject(DataSource) private readonly dataSource: DataSource,
    @Inject(AccessService) private readonly access: AccessService,
    @Inject(UsersService) private readonly users: UsersService,
    @Inject(SessionsService) private readonly sessions: SessionsService,
  ) {}

  async initializeSuperAdmin(
    username = 'admin',
    displayName = '超级管理员',
  ): Promise<InitAdminResult> {
    const temporaryPassword = generateTemporaryPassword();
    const passwordHash = await hashPassword(temporaryPassword);
    const expiresAt = new Date(Date.now() + TEMP_PASSWORD_TTL_MS);

    return this.dataSource.transaction(async (manager) => {
      const superAdminRole = await this.access.ensureSuperAdminRole(manager);
      await this.access.findByIdForUpdate(superAdminRole.id, manager);
      const existingAdmins = await this.users.countByRoleId(
        superAdminRole.id,
        manager,
      );
      if (existingAdmins > 0) {
        return { created: false, username };
      }
      await this.users.createUser(
        {
          username,
          displayName,
          email: null,
          roleId: superAdminRole.id,
          departmentId: null,
          enabled: true,
          passwordHash,
          mustChangePassword: true,
          tempPasswordExpiresAt: expiresAt,
        },
        manager,
      );
      return { created: true, username, temporaryPassword };
    });
  }

  async recoverSuperAdmin(username: string): Promise<ResetPasswordResult> {
    const temporaryPassword = generateTemporaryPassword();
    const passwordHash = await hashPassword(temporaryPassword);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + TEMP_PASSWORD_TTL_MS);

    return this.dataSource.transaction(async (manager) => {
      const superAdminRole = await this.access.ensureSuperAdminRole(manager);
      await this.access.findByIdForUpdate(superAdminRole.id, manager);
      const user = await this.users.findAuthByUsername(username, manager, true);
      if (!user || user.roleId !== superAdminRole.id) {
        throw new AppError({
          status: 404,
          code: ERROR_CODES.SUPER_ADMIN_NOT_FOUND,
          message: '指定的超级管理员账号不存在',
        });
      }
      await this.users.updatePassword(
        user.id,
        {
          passwordHash,
          mustChangePassword: true,
          tempPasswordExpiresAt: expiresAt,
        },
        manager,
      );
      await manager.delete(AccountFactor, { userId: user.id });
      await this.sessions.revokeAllForUser(user.id, now, manager);
      return {
        userId: user.id,
        temporaryPassword,
        tempPasswordExpiresAt: expiresAt.toISOString(),
      };
    });
  }
}

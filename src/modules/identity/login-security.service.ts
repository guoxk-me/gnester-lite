import { ERROR_CODES } from '../../common/error-codes.js';
import { Inject, Injectable } from '@nestjs/common';
import { AppError } from '../../common/app-error.js';
import { AuditService } from '../audit/audit.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { UsersService } from '../users/users.service.js';
import type { AuthenticatedPrincipal } from './identity.types.js';
import { DataScopeService } from './data-scope.service.js';

// AI modified: limit account recovery dependencies to the security endpoints.
@Injectable()
export class LoginSecurityService {
  constructor(
    @Inject(DataScopeService) private readonly dataScope: DataScopeService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(UsersService) private readonly users: UsersService,
  ) {}

  async loginSecurityOverview(actor: AuthenticatedPrincipal) {
    const security = await this.settings.security();
    return this.audit.loginSecurityOverview(
      security.maxLoginFailures,
      new Date(),
      (await this.dataScope.resolveDataScope(actor)).userIds,
    );
  }

  async unlockLoginAccount(id: string, actor: AuthenticatedPrincipal) {
    const user = await this.users.findById(id);
    if (!user)
      throw new AppError({
        status: 404,
        code: ERROR_CODES.USER_NOT_FOUND,
        message: '用户不存在',
      });
    await this.audit.record({
      action: 'admin.login_unlocked',
      actorUserId: actor.user.id,
      actorUsername: actor.user.username,
      actorDisplayName: actor.user.displayName,
      targetType: 'user',
      targetId: user.id,
      targetLabel: user.username,
      status: 'success',
      ipAddress: actor.session.ipAddress,
    });
    return { unlocked: true };
  }
}

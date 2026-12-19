import { randomBytes, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { getConfigToken, type ConfigType } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, type EntityManager, type Repository } from 'typeorm';
import type { authConfig } from '../../config/auth.config.js';
import { AppError } from '../../common/app-error.js';
import { ERROR_CODES } from '../../common/error-codes.js';
import {
  acceptAuthenticatorCode,
  openAuthenticator,
  recoveryDigest,
  sealAuthenticator,
} from '../../common/account-factor.js';
import {
  hashPassword,
  validatePasswordPolicy,
  verifyPassword,
} from '../../common/password.js';
import { UsersService } from '../users/users.service.js';
import type { UserAuthRecord } from '../users/users.types.js';
import { SessionsService } from '../sessions/sessions.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { AuditService } from '../audit/audit.service.js';
import { AccountFactor } from './account-factor.entity.js';
import type { AuthenticatedPrincipal } from './identity.types.js';

type FactorChange =
  | { kind: 'recovery' }
  | { kind: 'enable'; secret: string }
  | { kind: 'disable' };

@Injectable()
export class AccountSecurityService {
  constructor(
    @InjectRepository(AccountFactor)
    private readonly factors: Repository<AccountFactor>,
    @Inject(DataSource) private readonly db: DataSource,
    @Inject(getConfigToken('auth'))
    private readonly auth: ConfigType<typeof authConfig>,
    @Inject(UsersService) private readonly users: UsersService,
    @Inject(SessionsService) private readonly sessions: SessionsService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async status(userId: string) {
    const factor = await this.factors.findOneBy({ userId });
    return {
      enabled: !!factor?.totpSecret,
      hasRecoveryCode: !!factor?.recoveryHash,
      canEnroll: !!this.auth.authenticatorKey,
    };
  }

  // AI modified: callers hold the account row lock until a login or security change commits.
  async authorizeFactor(
    user: UserAuthRecord,
    code: string,
    manager: EntityManager,
  ) {
    const repo = manager.getRepository(AccountFactor);
    const factor = await repo.findOneBy({ userId: user.id });
    if (!factor?.totpSecret) return;
    if (!code)
      return new AppError({
        status: 401,
        code: ERROR_CODES.TOTP_REQUIRED,
        message: '请输入认证器验证码',
      });
    const secret = openAuthenticator(
      factor.totpSecret,
      user.id,
      this.auth.authenticatorKey,
    );
    const step = acceptAuthenticatorCode(secret, code, factor.lastStep);
    if (step === null) return this.invalidCode();
    await repo.update(user.id, { lastStep: step });
  }
  private invalidCode() {
    return new AppError({
      status: 400,
      code: ERROR_CODES.INVALID_TOTP,
      message: '验证码不正确或已使用，请输入新的验证码',
    });
  }
  async change(
    principal: AuthenticatedPrincipal,
    password: string,
    code: string,
    change: FactorChange,
    source: { ipAddress: string; userAgent: string },
  ) {
    const policy = await this.settings.security();
    const result = await this.db.transaction(async (manager) => {
      const user = await this.users.findByIdForUpdate(
        principal.user.id,
        manager,
      );
      if (
        !user?.enabled ||
        !(await this.sessions.renewIdleDeadline(
          principal.session,
          new Date(),
          manager,
        ))
      ) {
        throw new AppError({
          status: 401,
          code: ERROR_CODES.UNAUTHORIZED,
          message: '请重新登录',
        });
      }
      if (
        (await this.audit.recentFailedLogins(user.id, new Date(), manager)) >=
        policy.maxLoginFailures
      )
        throw new AppError({
          status: 429,
          code: ERROR_CODES.LOGIN_RETRY_LATER,
          message: '尝试次数过多，请稍后重试',
        });
      const event = {
        actorUserId: user.id,
        actorUsername: user.username,
        actorDisplayName: user.displayName,
        targetType: 'user',
        targetId: user.id,
        targetLabel: user.username,
        // AI modified: the device and network can change after sign-in.
        ipAddress: source.ipAddress,
        userAgent: source.userAgent,
      };
      const repo = manager.getRepository(AccountFactor);
      const previous = await repo.findOneBy({ userId: user.id });
      let denied: AppError | undefined;
      if (!(await verifyPassword(password, user.passwordHash)))
        denied = new AppError({
          status: 400,
          code: ERROR_CODES.INVALID_CURRENT_PASSWORD,
          message: '当前密码不正确',
        });
      else if (change.kind === 'enable' && previous?.totpSecret) {
        throw new AppError({
          status: 409,
          code: ERROR_CODES.VALIDATION_FAILED,
          message: '已绑定认证器，请先解除现有绑定',
        });
      } else if (change.kind !== 'enable')
        denied = await this.authorizeFactor(user, code, manager);
      const step =
        change.kind === 'enable'
          ? acceptAuthenticatorCode(change.secret, code, -1)
          : null;
      if (change.kind === 'enable' && step === null)
        denied ??= this.invalidCode();
      if (denied) {
        await this.audit.record(
          {
            ...event,
            action: 'auth.security_verification',
            status: 'failure',
            detail: { reason: denied.code, operation: 'manage-security' },
          },
          manager,
        );
        return denied;
      }
      let recoveryCode: string | undefined;
      // Re-read after authorization so saving the row cannot roll back a consumed time step.
      const factor =
        (await repo.findOneBy({ userId: user.id })) ??
        repo.create({
          userId: user.id,
          totpSecret: null,
          lastStep: -1,
          recoveryHash: null,
        });
      if (change.kind === 'recovery' || change.kind === 'enable') {
        recoveryCode = randomBytes(24).toString('hex');
        factor.recoveryHash = recoveryDigest(recoveryCode);
      }
      if (change.kind === 'enable' && step !== null) {
        factor.totpSecret = sealAuthenticator(
          change.secret,
          user.id,
          this.auth.authenticatorKey,
        );
        factor.lastStep = step;
      } else if (change.kind === 'disable') {
        factor.totpSecret = null;
        factor.lastStep = -1;
      }
      await repo.save(factor);
      await this.sessions.revokeOtherSessions(
        user.id,
        principal.session.id,
        new Date(),
        manager,
      );
      await this.audit.record(
        {
          ...event,
          action: 'auth.factors_updated',
          status: 'success',
          detail: { operation: change.kind },
        },
        manager,
      );
      return {
        enabled: !!factor.totpSecret,
        hasRecoveryCode: !!factor.recoveryHash,
        recoveryCode,
      };
    });
    if (result instanceof AppError) throw result;
    return result;
  }
  async recover(
    username: string,
    code: string,
    password: string,
    ipAddress: string,
    userAgent: string,
  ) {
    const policy = await this.settings.security();
    const weak = validatePasswordPolicy(password, policy.passwordMinLength);
    if (weak)
      throw new AppError({
        status: 400,
        code: ERROR_CODES.WEAK_PASSWORD,
        message: weak,
      });
    const invalid = () =>
      new AppError({
        status: 400,
        code: ERROR_CODES.INVALID_RECOVERY_CODE,
        message: '账号或恢复码无效',
      });
    if (!/^[a-f0-9]{48}$/i.test(code) || !username.trim()) throw invalid();
    await this.db.transaction(async (manager) => {
      const user = await this.users.findAuthByUsername(username, manager, true);
      const factor = user?.enabled
        ? await manager.findOneBy(AccountFactor, { userId: user.id })
        : null;
      if (
        !user ||
        !factor?.recoveryHash ||
        !timingSafeEqual(
          Buffer.from(factor.recoveryHash),
          Buffer.from(recoveryDigest(code)),
        )
      )
        throw invalid();
      if (await verifyPassword(password, user.passwordHash))
        throw new AppError({
          status: 400,
          code: ERROR_CODES.PASSWORD_UNCHANGED,
          message: '新密码不能与当前密码相同',
        });
      await this.users.updatePassword(
        user.id,
        {
          passwordHash: await hashPassword(password),
          mustChangePassword: false,
          tempPasswordExpiresAt: null,
        },
        manager,
      );
      await manager.delete(AccountFactor, { userId: user.id });
      await this.sessions.revokeAllForUser(user.id, new Date(), manager);
      await this.audit.record(
        {
          action: 'auth.password_recovered',
          status: 'success',
          actorUserId: user.id,
          actorUsername: user.username,
          actorDisplayName: user.displayName,
          targetType: 'user',
          targetId: user.id,
          targetLabel: user.username,
          ipAddress,
          userAgent,
        },
        manager,
      );
    });
    return { recovered: true };
  }
}

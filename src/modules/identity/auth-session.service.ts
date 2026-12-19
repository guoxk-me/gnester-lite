import type { Pagination } from '../../common/pagination.js';
import { AccountSecurityService } from './account-security.service.js';
import { CompletedWrite } from '../../common/completed-write.entity.js';
import { Inject, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, type EntityManager, type Repository } from 'typeorm';
import { AppError } from '../../common/app-error.js';
import { ERROR_CODES } from '../../common/error-codes.js';
import {
  hashPassword,
  validatePasswordPolicy,
  verifyPassword,
} from '../../common/password.js';
import { AccessService } from '../access/access.service.js';
import type { AppAbility, RoleRecord } from '../access/access.types.js';
import { AuditService } from '../audit/audit.service.js';
import type {
  AuditLogListResult,
  RecordAuditLogInput,
} from '../audit/audit.types.js';
import { DepartmentsService } from '../departments/departments.service.js';
import { FilesService } from '../files/files.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { SessionsService } from '../sessions/sessions.service.js';
import type {
  CreatedSession,
  SessionRecord,
  SessionSummary,
} from '../sessions/sessions.types.js';
import { UsersService } from '../users/users.service.js';
import type {
  UpdateSelfProfileInput,
  UserRecord,
  UserAuthRecord,
} from '../users/users.types.js';
import type {
  AuthenticatedPrincipal,
  SessionResponsePayload,
} from './identity.types.js';

@Injectable()
export class AuthSessionService {
  constructor(
    @InjectRepository(CompletedWrite)
    private readonly completedWrites: Repository<CompletedWrite>,
    @Inject(AccountSecurityService)
    private readonly accountSecurity: AccountSecurityService,
    @Inject(DataSource) private readonly dataSource: DataSource,
    @Inject(AccessService) private readonly access: AccessService,
    @Inject(DepartmentsService)
    private readonly departments: DepartmentsService,
    @Inject(SessionsService) private readonly sessions: SessionsService,
    @Inject(UsersService) private readonly users: UsersService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @InjectPinoLogger(AuthSessionService.name)
    private readonly logger: PinoLogger,
    @Inject(FilesService) private readonly files: FilesService,
  ) {}

  hasWriteReceipt(
    accountId: string,
    operation: string,
    operationId: string,
  ): Promise<boolean> {
    return this.completedWrites.existsBy({ accountId, operation, operationId });
  }

  toSessionPayload(
    session: SessionRecord,
    user: UserRecord,
    role: RoleRecord,
    departmentName: string | null = null,
  ): SessionResponsePayload {
    const isSuperAdmin = this.access.isSuperAdminRole(role);
    return {
      authContext: session.authContext,
      expiresAt: Math.min(
        session.idleExpiresAt.getTime(),
        session.absoluteExpiresAt.getTime(),
      ),
      mustChangePassword: user.mustChangePassword,
      user: {
        id: user.id,
        username: user.username,
        displayName: user.displayName,
        email: user.email,
        avatarUrl: user.avatarUrl,
        departmentId: user.departmentId,
        departmentName,
        roleId: role.id,
        dataScope: role.dataScope,
        customDeptIds: role.customDeptIds,
        roleCode: role.code,
        roleName: role.name,
        isSuperAdmin,
        permissions: isSuperAdmin
          ? [{ action: 'manage', subject: 'all' }]
          : role.permissions,
      },
    };
  }

  async buildSessionPayload(
    session: SessionRecord,
    user: UserRecord,
    role: RoleRecord,
  ): Promise<SessionResponsePayload> {
    const department = user.departmentId
      ? await this.departments.findById(user.departmentId)
      : null;
    // AI modified: the account badge reflects the currently effective scope after department deletion.
    const customDeptIds =
      role.dataScope === 'custom'
        ? [...(await this.departments.findByIds(role.customDeptIds)).keys()]
        : [];
    const dataScope = this.access.isSuperAdminRole(role)
      ? 'all'
      : (role.dataScope === 'custom' && !customDeptIds.length) ||
          (['dept', 'dept_and_sub'].includes(role.dataScope) && !department)
        ? 'self'
        : role.dataScope;
    return this.toSessionPayload(
      session,
      user,
      { ...role, dataScope, customDeptIds },
      department?.name ?? null,
    );
  }

  async resolvePrincipal(
    rawToken: string | undefined,
    options: { touchActivity: boolean },
  ): Promise<AuthenticatedPrincipal | null> {
    if (!rawToken) return null;
    const now = new Date();
    const session = await this.sessions.findActiveByRawToken(rawToken, now);
    if (!session) return null;
    const user = await this.users.findById(session.userId);
    if (!user || !user.enabled) return null;
    const role = await this.access.findById(user.roleId);
    if (!role) return null;
    if (options.touchActivity) {
      await this.sessions.touchActivity(session, now);
    }
    return {
      session,
      user,
      role,
      isSuperAdmin: this.access.isSuperAdminRole(role),
    };
  }

  createAbilityForPrincipal(principal: AuthenticatedPrincipal): AppAbility {
    return this.access.createAbilityForRole(principal.role);
  }

  hasPermission(
    principal: AuthenticatedPrincipal,
    action: string,
    subject: string,
  ): boolean {
    return this.access.hasPermission(principal.role, action, subject);
  }

  // AI modified: login and screen unlock hold the same account row lock through the audit write.
  private async checkAccountPassword(
    user: UserAuthRecord,
    password: string,
    attempt: Pick<RecordAuditLogInput, 'ipAddress' | 'userAgent'> & {
      action: 'auth.login' | 'auth.unlock_screen';
      targetId: string;
    },
    maxFailures: number,
    manager: EntityManager,
  ): Promise<AppError | undefined> {
    const failures = await this.audit.recentFailedLogins(
      user.id,
      new Date(),
      manager,
    );
    const isLocked = failures >= maxFailures;
    if (!isLocked && (await verifyPassword(password, user.passwordHash)))
      return;
    if (!isLocked || attempt.action === 'auth.unlock_screen') {
      await this.audit.record(
        {
          ...attempt,
          actorUserId: user.id,
          actorUsername: user.username,
          actorDisplayName: user.displayName,
          targetType: 'session',
          targetLabel: user.username,
          status: 'failure',
          detail: {
            reason: isLocked ? 'LOGIN_RETRY_LATER' : 'INVALID_CREDENTIALS',
          },
        },
        manager,
      );
    }
    const revokeSession =
      !isLocked &&
      attempt.action === 'auth.unlock_screen' &&
      failures + 1 >= maxFailures;
    if (revokeSession)
      await this.sessions.revokeById(
        attempt.targetId,
        user.id,
        new Date(),
        manager,
      );
    // Return the refusal so the transaction commits its failure record and any revocation first.
    return isLocked || revokeSession
      ? new AppError({
          status: 429,
          code: ERROR_CODES.LOGIN_RETRY_LATER,
          message: '登录失败次数过多，请在 15 分钟后重试',
        })
      : new AppError({
          status: 401,
          code: ERROR_CODES.INVALID_CREDENTIALS,
          message:
            attempt.action === 'auth.login' ? '用户名或密码错误' : '密码不正确',
        });
  }

  async verifyOwnPassword(
    principal: AuthenticatedPrincipal,
    password: unknown,
    ipAddress: string,
    userAgent: string,
  ) {
    if (typeof password !== 'string' || !password) {
      throw AppError.validation('请输入当前密码');
    }
    const security = await this.settings.security();
    const refusal = await this.dataSource.transaction(async (manager) => {
      const user = await this.users.findByIdForUpdate(
        principal.user.id,
        manager,
      );
      const expired = new AppError({
        status: 401,
        code: ERROR_CODES.UNAUTHORIZED,
        message: '登录状态已失效，请重新登录',
      });
      if (!user?.enabled) return expired;
      const attempt = {
        action: 'auth.unlock_screen' as const,
        targetId: principal.session.id,
        ipAddress,
        userAgent,
      };
      const denied = await this.checkAccountPassword(
        user,
        password,
        attempt,
        security.maxLoginFailures,
        manager,
      );
      if (denied) return denied;
      if (
        !(await this.sessions.renewIdleDeadline(
          principal.session,
          new Date(),
          manager,
        ))
      )
        return expired;
      await this.audit.record(
        {
          ...attempt,
          actorUserId: user.id,
          actorUsername: user.username,
          actorDisplayName: user.displayName,
          targetType: 'session',
          targetLabel: user.username,
          status: 'success',
        },
        manager,
      );
    });
    if (refusal) throw refusal;
    return { verified: true as const };
  }

  async login(input: {
    otpCode?: string;
    username: string;
    password: string;
    remember: boolean;
    userAgent: string;
    ipAddress: string;
  }): Promise<{ payload: SessionResponsePayload; created: CreatedSession }> {
    const username = input.username.trim();
    if (!username || !input.password) {
      throw new AppError({
        status: 400,
        code: ERROR_CODES.INVALID_CREDENTIALS,
        message: '请输入用户名和密码',
      });
    }
    const security = await this.settings.security();
    const signedIn = await this.dataSource.transaction(async (manager) => {
      const user = await this.users.findAuthByUsername(username, manager, true);
      if (!user) {
        await this.audit.record(
          {
            actorUsername: username,
            action: 'auth.login',
            targetType: 'session',
            targetLabel: username,
            status: 'failure',
            ipAddress: input.ipAddress,
            userAgent: input.userAgent,
            detail: { reason: 'INVALID_CREDENTIALS' },
          },
          manager,
        );
        return new AppError({
          status: 401,
          code: ERROR_CODES.INVALID_CREDENTIALS,
          message: '用户名或密码错误',
        });
      }
      const denied = await this.checkAccountPassword(
        user,
        input.password,
        {
          action: 'auth.login',
          targetId: user.id,
          ipAddress: input.ipAddress,
          userAgent: input.userAgent,
        },
        security.maxLoginFailures,
        manager,
      );
      if (denied) return denied;
      const now = new Date();
      if (!user.enabled) {
        await this.audit.record(
          {
            actorUserId: user.id,
            actorUsername: user.username,
            actorDisplayName: user.displayName,
            action: 'auth.login',
            targetType: 'session',
            targetId: user.id,
            targetLabel: user.username,
            status: 'failure',
            ipAddress: input.ipAddress,
            userAgent: input.userAgent,
            detail: { reason: 'ACCOUNT_DISABLED' },
          },
          manager,
        );
        return new AppError({
          status: 403,
          code: ERROR_CODES.ACCOUNT_DISABLED,
          message: '当前账号已被停用，请联系管理员',
        });
      }
      if (
        user.mustChangePassword &&
        user.tempPasswordExpiresAt &&
        new Date(user.tempPasswordExpiresAt).getTime() <= now.getTime()
      ) {
        await this.audit.record(
          {
            actorUserId: user.id,
            actorUsername: user.username,
            actorDisplayName: user.displayName,
            action: 'auth.login',
            targetType: 'session',
            targetId: user.id,
            targetLabel: user.username,
            status: 'failure',
            ipAddress: input.ipAddress,
            userAgent: input.userAgent,
            detail: { reason: 'TEMP_PASSWORD_EXPIRED' },
          },
          manager,
        );
        return new AppError({
          status: 401,
          code: ERROR_CODES.TEMP_PASSWORD_EXPIRED,
          message: '临时密码已过期，请联系超级管理员重新重置',
        });
      }
      const role = await this.access.findById(user.roleId, manager);
      if (!role) {
        throw new AppError({
          status: 403,
          code: ERROR_CODES.ROLE_NOT_FOUND,
          message: '账号角色无效，请联系管理员',
        });
      }
      const factorRefusal = await this.accountSecurity.authorizeFactor(
        user,
        input.otpCode ?? '',
        manager,
      );
      if (factorRefusal) {
        if (factorRefusal.code !== ERROR_CODES.TOTP_REQUIRED)
          await this.audit.record(
            {
              action: 'auth.login',
              status: 'failure',
              actorUserId: user.id,
              actorUsername: user.username,
              targetType: 'session',
              targetId: user.id,
              targetLabel: user.username,
              ipAddress: input.ipAddress,
              userAgent: input.userAgent,
              detail: { reason: factorRefusal.code },
            },
            manager,
          );
        return factorRefusal;
      }
      const created = await this.sessions.createSession(
        {
          userId: user.id,
          remember: input.remember,
          idleMinutes: security.sessionIdleTimeoutMinutes,
          rememberDays: security.rememberMeDays,
          userAgent: input.userAgent,
          ipAddress: input.ipAddress,
          now,
        },
        manager,
      );
      await this.audit.record(
        {
          actorUserId: user.id,
          actorUsername: user.username,
          actorDisplayName: user.displayName,
          action: 'auth.login',
          targetType: 'session',
          targetId: created.session.id,
          targetLabel: user.username,
          status: 'success',
          ipAddress: input.ipAddress,
          userAgent: input.userAgent,
          detail: { remember: input.remember },
        },
        manager,
      );
      return { created, user, role };
    });
    if (signedIn instanceof AppError) throw signedIn;
    const { created, user, role } = signedIn;
    this.logger.info(
      { event: 'auth.login', userId: user.id, remember: input.remember },
      'User signed in',
    );
    return {
      payload: await this.buildSessionPayload(created.session, user, role),
      created,
    };
  }

  async logoutCurrent(principal: AuthenticatedPrincipal): Promise<void> {
    await this.sessions.revokeById(principal.session.id, principal.user.id);
    await this.audit.recordBestEffort({
      actorUserId: principal.user.id,
      actorUsername: principal.user.username,
      actorDisplayName: principal.user.displayName,
      action: 'auth.logout',
      targetType: 'session',
      targetId: principal.session.id,
      targetLabel: principal.user.username,
      status: 'success',
      ipAddress: principal.session.ipAddress,
      userAgent: principal.session.userAgent,
    });
    this.logger.info(
      { event: 'auth.logout', userId: principal.user.id },
      'User signed out',
    );
  }

  async changeOwnPassword(
    principal: AuthenticatedPrincipal,
    input: { currentPassword: string; newPassword: string },
  ): Promise<{
    rawToken: string;
    cookieMaxAgeSeconds?: number;
    payload: SessionResponsePayload;
  }> {
    const security = await this.settings.security();
    const policyError = validatePasswordPolicy(
      input.newPassword,
      security.passwordMinLength,
    );
    if (policyError) {
      throw new AppError({
        status: 400,
        code: ERROR_CODES.WEAK_PASSWORD,
        message: policyError,
        fieldErrors: { newPassword: policyError },
      });
    }
    if (input.currentPassword === input.newPassword) {
      throw new AppError({
        status: 400,
        code: ERROR_CODES.PASSWORD_UNCHANGED,
        message: '新密码不能与当前密码相同',
        fieldErrors: { newPassword: '新密码不能与当前密码相同' },
      });
    }
    const now = new Date();
    const newHash = await hashPassword(input.newPassword);

    const result = await this.dataSource.transaction(async (manager) => {
      const authUser = await this.users.findByIdForUpdate(
        principal.user.id,
        manager,
      );
      if (!authUser || !authUser.enabled) {
        throw new AppError({
          status: 403,
          code: ERROR_CODES.ACCOUNT_DISABLED,
          message: '当前账号不可用',
        });
      }
      const verified = await verifyPassword(
        input.currentPassword,
        authUser.passwordHash,
      );
      if (!verified) {
        throw new AppError({
          status: 400,
          code: ERROR_CODES.INVALID_CURRENT_PASSWORD,
          message: '当前密码不正确',
          fieldErrors: { currentPassword: '当前密码不正确' },
        });
      }
      const updatedUser = await this.users.updatePassword(
        authUser.id,
        {
          passwordHash: newHash,
          mustChangePassword: false,
          tempPasswordExpiresAt: null,
        },
        manager,
      );
      await this.sessions.revokeOtherSessions(
        authUser.id,
        principal.session.id,
        now,
        manager,
      );
      const rotated = await this.sessions.rotateToken(
        principal.session.id,
        now,
        manager,
      );
      await this.audit.record(
        {
          actorUserId: principal.user.id,
          actorUsername: principal.user.username,
          actorDisplayName: principal.user.displayName,
          action: 'auth.password_changed',
          targetType: 'user',
          targetId: principal.user.id,
          targetLabel: principal.user.username,
          status: 'success',
          ipAddress: principal.session.ipAddress,
          userAgent: principal.session.userAgent,
        },
        manager,
      );
      return { updatedUser, rotated };
    });

    this.logger.info(
      { event: 'auth.password_changed', userId: principal.user.id },
      'User changed own password',
    );
    const remainingSeconds = result.rotated.remember
      ? Math.max(
          0,
          Math.floor(
            (result.rotated.absoluteExpiresAt.getTime() - now.getTime()) / 1000,
          ),
        )
      : undefined;

    return {
      rawToken: result.rotated.rawToken,
      cookieMaxAgeSeconds: remainingSeconds,
      payload: await this.buildSessionPayload(
        principal.session,
        result.updatedUser,
        principal.role,
      ),
    };
  }

  async updateOwnProfile(
    principal: AuthenticatedPrincipal,
    input: UpdateSelfProfileInput,
  ): Promise<SessionResponsePayload> {
    if (!input.displayName.trim()) {
      throw new AppError({
        status: 400,
        code: ERROR_CODES.INVALID_PROFILE,
        message: '请输入显示名称',
        fieldErrors: { displayName: '请输入显示名称' },
      });
    }
    if (input.avatarUrl) {
      // Only bind an existing stored image, including when an API caller skips the upload picker.
      await this.files.requireAvatarImage(input.avatarUrl.split('/')[3] ?? '');
    }
    const updatedUser = await this.users.updateSelfProfile(
      principal.user.id,
      input,
    );
    await this.audit.recordBestEffort({
      actorUserId: principal.user.id,
      actorUsername: principal.user.username,
      actorDisplayName: updatedUser.displayName,
      action: 'auth.profile_updated',
      targetType: 'user',
      targetId: principal.user.id,
      targetLabel: principal.user.username,
      status: 'success',
      ipAddress: principal.session.ipAddress,
      userAgent: principal.session.userAgent,
      detail: {
        displayName: updatedUser.displayName,
        email: updatedUser.email,
        avatarUrl: updatedUser.avatarUrl,
      },
    });
    return this.buildSessionPayload(
      principal.session,
      updatedUser,
      principal.role,
    );
  }

  async listOwnActivity(
    principal: AuthenticatedPrincipal,
    query: Pagination,
  ): Promise<AuditLogListResult> {
    return this.audit.listLogs({
      actorUserId: principal.user.id,
      page: query.page,
      pageSize: query.pageSize,
    });
  }

  async listOwnSessions(
    principal: AuthenticatedPrincipal,
  ): Promise<readonly SessionSummary[]> {
    return this.sessions.listUserSessions(
      principal.user.id,
      principal.session.id,
    );
  }

  async revokeOwnSession(
    principal: AuthenticatedPrincipal,
    targetSessionId: string,
  ): Promise<void> {
    const revoked = await this.sessions.revokeById(
      targetSessionId,
      principal.user.id,
    );
    if (!revoked) {
      throw new AppError({
        status: 404,
        code: ERROR_CODES.SESSION_NOT_FOUND,
        message: '会话不存在或已撤销',
      });
    }
  }

  async revokeOtherOwnSessions(
    principal: AuthenticatedPrincipal,
  ): Promise<number> {
    return this.sessions.revokeOtherSessions(
      principal.user.id,
      principal.session.id,
    );
  }

  async revokeAllOwnSessions(
    principal: AuthenticatedPrincipal,
  ): Promise<number> {
    return this.sessions.revokeAllForUser(principal.user.id);
  }
}

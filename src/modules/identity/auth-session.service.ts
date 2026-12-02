import { CompletedWrite } from '../../common/completed-write.entity.js';
import { Inject, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { AppError } from '../../common/app-error.js';
import {
  hashPassword,
  validatePasswordPolicy,
  verifyPassword,
} from '../../common/password.js';
import { AccessService } from '../access/access.service.js';
import type { AppAbility, RoleRecord } from '../access/access.types.js';
import { AuditService } from '../audit/audit.service.js';
import type { AuditLogListResult } from '../audit/audit.types.js';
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
} from '../users/users.types.js';
import type {
  AuthenticatedPrincipal,
  SessionResponsePayload,
} from './identity.types.js';

@Injectable()
export class AuthSessionService {
  constructor(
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
    return this.dataSource
      .getRepository(CompletedWrite)
      .existsBy({ accountId, operation, operationId });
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

  async login(input: {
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
        code: 'INVALID_CREDENTIALS',
        message: '请输入用户名和密码',
      });
    }
    const now = new Date();
    const user = await this.users.findAuthByUsername(username);
    if (!user) {
      await this.audit.recordBestEffort({
        actorUsername: username,
        action: 'auth.login',
        targetType: 'session',
        targetLabel: username,
        status: 'failure',
        ipAddress: input.ipAddress,
        userAgent: input.userAgent,
        detail: { reason: 'INVALID_CREDENTIALS' },
      });
      throw new AppError({
        status: 401,
        code: 'INVALID_CREDENTIALS',
        message: '用户名或密码错误',
      });
    }
    const security = await this.settings.security();
    if (
      (await this.audit.recentFailedLogins(user.id, now)) >=
      security.maxLoginFailures
    ) {
      throw new AppError({
        status: 429,
        code: 'LOGIN_RETRY_LATER',
        message: '登录失败次数过多，请在 15 分钟后重试',
      });
    }
    const matched = await verifyPassword(input.password, user.passwordHash);
    if (!matched) {
      await this.audit.recordBestEffort({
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
        detail: { reason: 'INVALID_CREDENTIALS' },
      });
      throw new AppError({
        status: 401,
        code: 'INVALID_CREDENTIALS',
        message: '用户名或密码错误',
      });
    }
    if (!user.enabled) {
      await this.audit.recordBestEffort({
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
      });
      throw new AppError({
        status: 403,
        code: 'ACCOUNT_DISABLED',
        message: '当前账号已被停用，请联系管理员',
      });
    }
    if (
      user.mustChangePassword &&
      user.tempPasswordExpiresAt &&
      new Date(user.tempPasswordExpiresAt).getTime() <= now.getTime()
    ) {
      await this.audit.recordBestEffort({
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
      });
      throw new AppError({
        status: 401,
        code: 'TEMP_PASSWORD_EXPIRED',
        message: '临时密码已过期，请联系超级管理员重新重置',
      });
    }
    const role = await this.access.findById(user.roleId);
    if (!role) {
      throw new AppError({
        status: 403,
        code: 'ROLE_NOT_FOUND',
        message: '账号角色无效，请联系管理员',
      });
    }
    const created = await this.sessions.createSession({
      userId: user.id,
      remember: input.remember,
      idleMinutes: security.sessionIdleTimeoutMinutes,
      rememberDays: security.rememberMeDays,
      userAgent: input.userAgent,
      ipAddress: input.ipAddress,
      now,
    });
    await this.audit.recordBestEffort({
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
    });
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
        code: 'WEAK_PASSWORD',
        message: policyError,
        fieldErrors: { newPassword: policyError },
      });
    }
    if (input.currentPassword === input.newPassword) {
      throw new AppError({
        status: 400,
        code: 'PASSWORD_UNCHANGED',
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
          code: 'ACCOUNT_DISABLED',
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
          code: 'INVALID_CURRENT_PASSWORD',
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
      return { updatedUser, rotated };
    });

    await this.audit.recordBestEffort({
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
        code: 'INVALID_PROFILE',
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
    query: { readonly page: number; readonly pageSize: number },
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
        code: 'SESSION_NOT_FOUND',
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

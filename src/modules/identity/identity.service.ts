import { Inject, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { AppError } from '../../common/app-error.js';
import {
  generateTemporaryPassword,
  hashPassword,
  validatePasswordPolicy,
  verifyPassword,
} from '../../common/password.js';
import { AccessService } from '../access/access.service.js';
import type {
  CreateRoleInput,
  PermissionCatalogItem,
  RoleListQuery,
  RoleListResult,
  RoleRecord,
  UpdateRoleInput,
} from '../access/access.types.js';
import { AuditService } from '../audit/audit.service.js';
import type {
  AuditLogListQuery,
  AuditLogListResult,
  RecordAuditLogInput,
} from '../audit/audit.types.js';
import { SessionsService } from '../sessions/sessions.service.js';
import type {
  CreatedSession,
  SessionRecord,
  SessionSummary,
} from '../sessions/sessions.types.js';
import { UsersService } from '../users/users.service.js';
import type {
  UpdateSelfProfileInput,
  UserListQuery,
  UserRecord,
} from '../users/users.types.js';
import type {
  AdminSessionListItem,
  AdminSessionListQuery,
  AdminSessionListResult,
  AdminUserListItem,
  AuthenticatedPrincipal,
  CreateAdminUserResult,
  InitAdminResult,
  ResetPasswordResult,
  SessionResponsePayload,
} from './identity.types.js';

const TEMP_PASSWORD_TTL_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class IdentityService {
  constructor(
    @Inject(DataSource) private readonly dataSource: DataSource,
    @Inject(AccessService) private readonly access: AccessService,
    @Inject(UsersService) private readonly users: UsersService,
    @Inject(SessionsService) private readonly sessions: SessionsService,
    @Inject(AuditService) private readonly audit: AuditService,
    @InjectPinoLogger(IdentityService.name)
    private readonly logger: PinoLogger,
  ) {}

  private async recordAudit(input: RecordAuditLogInput): Promise<void> {
    try {
      await this.audit.record(input);
    } catch (error) {
      this.logger.warn(
        { event: 'audit.write_failed', action: input.action, err: error },
        'Failed to write audit log entry',
      );
    }
  }

  async listAuditLogs(query: AuditLogListQuery): Promise<AuditLogListResult> {
    return this.audit.listLogs(query);
  }

  toSessionPayload(
    session: SessionRecord,
    user: UserRecord,
    role: RoleRecord,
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
        roleId: role.id,
        roleCode: role.code,
        roleName: role.name,
        isSuperAdmin,
        permissions: isSuperAdmin
          ? [{ action: 'manage', subject: 'all' }]
          : role.permissions,
      },
    };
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
      await this.recordAudit({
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
    const matched = await verifyPassword(input.password, user.passwordHash);
    if (!matched) {
      await this.recordAudit({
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
      await this.recordAudit({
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
      await this.recordAudit({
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
      userAgent: input.userAgent,
      ipAddress: input.ipAddress,
      now,
    });
    await this.recordAudit({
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
      payload: this.toSessionPayload(created.session, user, role),
      created,
    };
  }

  async logoutCurrent(principal: AuthenticatedPrincipal): Promise<void> {
    await this.sessions.revokeById(principal.session.id, principal.user.id);
    await this.recordAudit({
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
    const policyError = validatePasswordPolicy(input.newPassword);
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

    await this.recordAudit({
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
      payload: this.toSessionPayload(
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
    const updatedUser = await this.users.updateSelfProfile(
      principal.user.id,
      input,
    );
    await this.recordAudit({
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
      },
    });
    return this.toSessionPayload(
      principal.session,
      updatedUser,
      principal.role,
    );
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

  // --- Super Admin: Online Sessions ---

  async listAdminSessions(
    principal: AuthenticatedPrincipal,
    query: AdminSessionListQuery,
  ): Promise<AdminSessionListResult> {
    const activeSessions = await this.sessions.listActiveSessions();
    if (!activeSessions.length) {
      return { records: [], total: 0 };
    }
    const { records: allUsers } = await this.users.listUsers({
      page: 1,
      pageSize: 1000,
    });
    const { records: allRoles } = await this.access.listRoles({
      page: 1,
      pageSize: 1000,
    });
    const userMap = new Map(allUsers.map((user) => [user.id, user]));
    const roleMap = new Map(allRoles.map((role) => [role.id, role]));

    const enriched: AdminSessionListItem[] = [];
    for (const session of activeSessions) {
      const user = userMap.get(session.userId);
      if (!user) continue;
      const role = roleMap.get(user.roleId);
      enriched.push({
        id: session.id,
        userId: user.id,
        username: user.username,
        displayName: user.displayName,
        roleName: role?.name ?? '',
        isSuperAdmin: role ? this.access.isSuperAdminRole(role) : false,
        remember: session.remember,
        current: session.id === principal.session.id,
        userAgent: session.userAgent,
        ipAddress: session.ipAddress,
        lastActiveAt: session.lastActiveAt.toISOString(),
        idleExpiresAt: session.idleExpiresAt.toISOString(),
        absoluteExpiresAt: session.absoluteExpiresAt.toISOString(),
        createdAt: session.createdAt.toISOString(),
      });
    }

    const keyword = query.keyword?.trim().toLowerCase() ?? '';
    const filtered = keyword
      ? enriched.filter(
          (item) =>
            item.username.toLowerCase().includes(keyword) ||
            item.displayName.toLowerCase().includes(keyword) ||
            item.ipAddress.toLowerCase().includes(keyword) ||
            item.userAgent.toLowerCase().includes(keyword) ||
            item.roleName.toLowerCase().includes(keyword),
        )
      : enriched;

    const start = (query.page - 1) * query.pageSize;
    return {
      records: filtered.slice(start, start + query.pageSize),
      total: filtered.length,
    };
  }

  async revokeAdminSession(
    principal: AuthenticatedPrincipal,
    sessionId: string,
  ): Promise<void> {
    const revoked = await this.sessions.revokeAnyById(sessionId);
    if (!revoked) {
      throw new AppError({
        status: 404,
        code: 'SESSION_NOT_FOUND',
        message: '会话不存在或已失效',
      });
    }
    await this.recordAudit({
      actorUserId: principal.user.id,
      actorUsername: principal.user.username,
      actorDisplayName: principal.user.displayName,
      action: 'admin.session_revoked',
      targetType: 'session',
      targetId: sessionId,
      targetLabel: sessionId,
      status: 'success',
      ipAddress: principal.session.ipAddress,
      userAgent: principal.session.userAgent,
    });
    this.logger.info(
      {
        event: 'admin.session_revoked',
        actorUserId: principal.user.id,
        sessionId,
      },
      'Admin revoked active session',
    );
  }

  // --- Super Admin: Roles ---

  getPermissionCatalog(): readonly PermissionCatalogItem[] {
    return this.access.getPermissionCatalog();
  }

  async listRoles(query: RoleListQuery): Promise<RoleListResult> {
    return this.access.listRoles(query);
  }

  async getRole(id: string): Promise<RoleRecord> {
    const role = await this.access.findById(id);
    if (!role) {
      throw new AppError({
        status: 404,
        code: 'ROLE_NOT_FOUND',
        message: '角色不存在',
      });
    }
    return role;
  }

  async createRole(
    input: CreateRoleInput,
    actor?: AuthenticatedPrincipal,
  ): Promise<RoleRecord> {
    const created = await this.access.createRole(input);
    if (actor) {
      await this.recordAudit({
        actorUserId: actor.user.id,
        actorUsername: actor.user.username,
        actorDisplayName: actor.user.displayName,
        action: 'admin.role_created',
        targetType: 'role',
        targetId: created.id,
        targetLabel: `${created.name} (${created.code})`,
        status: 'success',
        ipAddress: actor.session.ipAddress,
        userAgent: actor.session.userAgent,
        detail: {
          code: created.code,
          permissions: created.permissions.map(
            (p) => `${p.action}:${p.subject}`,
          ),
        },
      });
    }
    return created;
  }

  async updateRole(
    id: string,
    input: UpdateRoleInput,
    actor?: AuthenticatedPrincipal,
  ): Promise<RoleRecord> {
    const updated = await this.access.updateRole(id, input);
    if (actor) {
      await this.recordAudit({
        actorUserId: actor.user.id,
        actorUsername: actor.user.username,
        actorDisplayName: actor.user.displayName,
        action: 'admin.role_updated',
        targetType: 'role',
        targetId: updated.id,
        targetLabel: `${updated.name} (${updated.code})`,
        status: 'success',
        ipAddress: actor.session.ipAddress,
        userAgent: actor.session.userAgent,
        detail: {
          permissions: updated.permissions.map(
            (p) => `${p.action}:${p.subject}`,
          ),
        },
      });
    }
    return updated;
  }

  async deleteRole(id: string, actor?: AuthenticatedPrincipal): Promise<void> {
    const deleted = await this.dataSource.transaction(async (manager) => {
      const role = await this.access.findByIdForUpdate(id, manager);
      if (!role) {
        throw new AppError({
          status: 404,
          code: 'ROLE_NOT_FOUND',
          message: '角色不存在',
        });
      }
      if (role.isSystem) {
        throw new AppError({
          status: 403,
          code: 'SYSTEM_ROLE_PROTECTED',
          message: '内置超级管理员角色不可删除',
        });
      }
      const assigned = await this.users.countByRoleId(id, manager);
      if (assigned > 0) {
        throw new AppError({
          status: 409,
          code: 'ROLE_IN_USE',
          message: '该角色仍有关联用户，请先调整用户角色后再删除',
        });
      }
      await this.access.deleteRole(id, manager);
      return role;
    });
    if (actor) {
      await this.recordAudit({
        actorUserId: actor.user.id,
        actorUsername: actor.user.username,
        actorDisplayName: actor.user.displayName,
        action: 'admin.role_deleted',
        targetType: 'role',
        targetId: deleted.id,
        targetLabel: `${deleted.name} (${deleted.code})`,
        status: 'success',
        ipAddress: actor.session.ipAddress,
        userAgent: actor.session.userAgent,
      });
    }
  }

  // --- Super Admin: Users ---

  private attachRole(
    user: UserRecord,
    roleMap: Map<string, RoleRecord>,
  ): AdminUserListItem {
    const role = roleMap.get(user.roleId);
    return {
      ...user,
      roleCode: role?.code ?? '',
      roleName: role?.name ?? '',
      isSuperAdmin: role ? this.access.isSuperAdminRole(role) : false,
    };
  }

  async listUsers(
    query: UserListQuery,
  ): Promise<{ records: readonly AdminUserListItem[]; total: number }> {
    const result = await this.users.listUsers(query);
    const roleMap = await this.access.findByIds(
      result.records.map((u) => u.roleId),
    );
    return {
      records: result.records.map((user) => this.attachRole(user, roleMap)),
      total: result.total,
    };
  }

  async getUser(id: string): Promise<AdminUserListItem> {
    const user = await this.users.findById(id);
    if (!user) {
      throw new AppError({
        status: 404,
        code: 'USER_NOT_FOUND',
        message: '用户不存在',
      });
    }
    const roleMap = await this.access.findByIds([user.roleId]);
    return this.attachRole(user, roleMap);
  }

  async createAdminUser(
    input: {
      username: string;
      displayName: string;
      email: string | null;
      roleId: string;
      enabled: boolean;
    },
    actor?: AuthenticatedPrincipal,
  ): Promise<CreateAdminUserResult> {
    const temporaryPassword = generateTemporaryPassword();
    const passwordHash = await hashPassword(temporaryPassword);
    const expiresAt = new Date(Date.now() + TEMP_PASSWORD_TTL_MS);

    const { user, role } = await this.dataSource.transaction(
      async (manager) => {
        const lockedRole = await this.access.findByIdForUpdate(
          input.roleId,
          manager,
        );
        if (!lockedRole) {
          throw new AppError({
            status: 400,
            code: 'ROLE_NOT_FOUND',
            message: '所选角色不存在',
            fieldErrors: { roleId: '所选角色不存在' },
          });
        }
        const created = await this.users.createUser(
          {
            username: input.username,
            displayName: input.displayName,
            email: input.email,
            roleId: lockedRole.id,
            enabled: input.enabled,
            passwordHash,
            mustChangePassword: true,
            tempPasswordExpiresAt: expiresAt,
          },
          manager,
        );
        return { user: created, role: lockedRole };
      },
    );

    const roleMap = new Map([[role.id, role]]);
    const attached = this.attachRole(user, roleMap);
    if (actor) {
      await this.recordAudit({
        actorUserId: actor.user.id,
        actorUsername: actor.user.username,
        actorDisplayName: actor.user.displayName,
        action: 'admin.user_created',
        targetType: 'user',
        targetId: attached.id,
        targetLabel: `${attached.displayName} (${attached.username})`,
        status: 'success',
        ipAddress: actor.session.ipAddress,
        userAgent: actor.session.userAgent,
        detail: { roleCode: role.code, enabled: attached.enabled },
      });
    }
    return {
      user: attached,
      temporaryPassword,
    };
  }

  async updateAdminUser(
    actor: AuthenticatedPrincipal,
    targetId: string,
    input: {
      displayName: string;
      email: string | null;
      roleId: string;
      enabled: boolean;
    },
  ): Promise<AdminUserListItem> {
    const { updated, role } = await this.dataSource.transaction(
      async (manager) => {
        const superAdminRole = await this.access.ensureSuperAdminRole(manager);
        // Consistent lock order: lock super_admin role first, then target role, then target user.
        await this.access.findByIdForUpdate(superAdminRole.id, manager);
        const nextRole =
          input.roleId === superAdminRole.id
            ? superAdminRole
            : await this.access.findByIdForUpdate(input.roleId, manager);
        if (!nextRole) {
          throw new AppError({
            status: 400,
            code: 'ROLE_NOT_FOUND',
            message: '所选角色不存在',
            fieldErrors: { roleId: '所选角色不存在' },
          });
        }
        const target = await this.users.findByIdForUpdate(targetId, manager);
        if (!target) {
          throw new AppError({
            status: 404,
            code: 'USER_NOT_FOUND',
            message: '用户不存在',
          });
        }

        const isSelf = actor.user.id === target.id;
        const wasSuperAdmin = target.roleId === superAdminRole.id;
        const willBeSuperAdmin = nextRole.id === superAdminRole.id;

        if (isSelf && (!input.enabled || !willBeSuperAdmin)) {
          throw new AppError({
            status: 409,
            code: 'SELF_MODIFICATION_FORBIDDEN',
            message: '超级管理员不能停用或降级自己',
          });
        }
        if (
          wasSuperAdmin &&
          target.enabled &&
          (!input.enabled || !willBeSuperAdmin)
        ) {
          const remaining = await this.users.countEnabledByRoleId(
            superAdminRole.id,
            manager,
          );
          if (remaining <= 1) {
            throw new AppError({
              status: 409,
              code: 'LAST_SUPER_ADMIN',
              message: '系统至少需要保留一个启用的超级管理员',
            });
          }
        }

        const saved = await this.users.updateUser(target.id, input, manager);
        if (!input.enabled) {
          await this.sessions.revokeAllForUser(target.id, new Date(), manager);
        }
        return { updated: saved, role: nextRole };
      },
    );

    const roleMap = new Map([[role.id, role]]);
    const attached = this.attachRole(updated, roleMap);
    await this.recordAudit({
      actorUserId: actor.user.id,
      actorUsername: actor.user.username,
      actorDisplayName: actor.user.displayName,
      action: 'admin.user_updated',
      targetType: 'user',
      targetId: attached.id,
      targetLabel: `${attached.displayName} (${attached.username})`,
      status: 'success',
      ipAddress: actor.session.ipAddress,
      userAgent: actor.session.userAgent,
      detail: { roleCode: role.code, enabled: attached.enabled },
    });
    return attached;
  }

  async resetUserPassword(
    targetId: string,
    actor?: AuthenticatedPrincipal,
  ): Promise<ResetPasswordResult> {
    const temporaryPassword = generateTemporaryPassword();
    const passwordHash = await hashPassword(temporaryPassword);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + TEMP_PASSWORD_TTL_MS);

    const target = await this.dataSource.transaction(async (manager) => {
      const found = await this.users.findByIdForUpdate(targetId, manager);
      if (!found) {
        throw new AppError({
          status: 404,
          code: 'USER_NOT_FOUND',
          message: '用户不存在',
        });
      }
      await this.users.updatePassword(
        found.id,
        {
          passwordHash,
          mustChangePassword: true,
          tempPasswordExpiresAt: expiresAt,
        },
        manager,
      );
      await this.sessions.revokeAllForUser(found.id, now, manager);
      return found;
    });

    if (actor) {
      await this.recordAudit({
        actorUserId: actor.user.id,
        actorUsername: actor.user.username,
        actorDisplayName: actor.user.displayName,
        action: 'admin.password_reset',
        targetType: 'user',
        targetId: target.id,
        targetLabel: `${target.displayName} (${target.username})`,
        status: 'success',
        ipAddress: actor.session.ipAddress,
        userAgent: actor.session.userAgent,
      });
    }
    this.logger.info(
      { event: 'admin.password_reset', targetUserId: targetId },
      'Admin reset user password',
    );
    return {
      userId: targetId,
      temporaryPassword,
      tempPasswordExpiresAt: expiresAt.toISOString(),
    };
  }

  async deleteAdminUser(
    actor: AuthenticatedPrincipal,
    targetId: string,
  ): Promise<void> {
    if (actor.user.id === targetId) {
      throw new AppError({
        status: 409,
        code: 'SELF_MODIFICATION_FORBIDDEN',
        message: '超级管理员不能删除自己',
      });
    }
    const deletedTarget = await this.dataSource.transaction(async (manager) => {
      const superAdminRole = await this.access.ensureSuperAdminRole(manager);
      await this.access.findByIdForUpdate(superAdminRole.id, manager);
      const target = await this.users.findByIdForUpdate(targetId, manager);
      if (!target) {
        throw new AppError({
          status: 404,
          code: 'USER_NOT_FOUND',
          message: '用户不存在',
        });
      }
      if (target.roleId === superAdminRole.id && target.enabled) {
        const remaining = await this.users.countEnabledByRoleId(
          superAdminRole.id,
          manager,
        );
        if (remaining <= 1) {
          throw new AppError({
            status: 409,
            code: 'LAST_SUPER_ADMIN',
            message: '系统至少需要保留一个启用的超级管理员',
          });
        }
      }
      await this.sessions.revokeAllForUser(target.id, new Date(), manager);
      await this.users.deleteUser(target.id, manager);
      return target;
    });
    await this.recordAudit({
      actorUserId: actor.user.id,
      actorUsername: actor.user.username,
      actorDisplayName: actor.user.displayName,
      action: 'admin.user_deleted',
      targetType: 'user',
      targetId: deletedTarget.id,
      targetLabel: `${deletedTarget.displayName} (${deletedTarget.username})`,
      status: 'success',
      ipAddress: actor.session.ipAddress,
      userAgent: actor.session.userAgent,
    });
  }

  // --- Deployment CLI Commands ---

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
      const user = await this.users.findAuthByUsername(username, manager);
      if (!user || user.roleId !== superAdminRole.id) {
        throw new AppError({
          status: 404,
          code: 'SUPER_ADMIN_NOT_FOUND',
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
      await this.sessions.revokeAllForUser(user.id, now, manager);
      return {
        userId: user.id,
        temporaryPassword,
        tempPasswordExpiresAt: expiresAt.toISOString(),
      };
    });
  }
}

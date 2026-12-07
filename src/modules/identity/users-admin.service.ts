import { AccountFactor } from './account-factor.entity.js';
import { ERROR_CODES } from '../../common/error-codes.js';
import { checkDepartment } from './data-scope.js';
import { importRows, importText, importEnabled } from './batch-import.js';
import { Inject, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource, type EntityManager, IsNull } from 'typeorm';
import { AppError } from '../../common/app-error.js';
import {
  generateTemporaryPassword,
  hashPassword,
} from '../../common/password.js';
import { AccessService } from '../access/access.service.js';
import type { RoleRecord } from '../access/access.types.js';
import { AuditService } from '../audit/audit.service.js';
import { DepartmentsService } from '../departments/departments.service.js';
import type { DepartmentRecord } from '../departments/departments.types.js';
import { SessionsService } from '../sessions/sessions.service.js';
import { UsersService } from '../users/users.service.js';
import type { UserListQuery, UserRecord } from '../users/users.types.js';
import type {
  AdminSessionListItem,
  AdminSessionListQuery,
  AdminSessionListResult,
  AdminUserListItem,
  AuthenticatedPrincipal,
  CreateAdminUserResult,
  InitAdminResult,
  ResetPasswordResult,
} from './identity.types.js';
import { DataScopeService } from './data-scope.service.js';
import { NotificationsAdminService } from './notifications-admin.service.js';

const TEMP_PASSWORD_TTL_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class UsersAdminService {
  constructor(
    @Inject(SessionsService) private readonly sessions: SessionsService,
    @Inject(UsersService) private readonly users: UsersService,
    @Inject(AccessService) private readonly access: AccessService,
    @Inject(NotificationsAdminService)
    private readonly inbox: NotificationsAdminService,
    @Inject(AuditService) private readonly audit: AuditService,
    @InjectPinoLogger(UsersAdminService.name)
    private readonly logger: PinoLogger,
    @Inject(DataScopeService) private readonly dataScope: DataScopeService,
    @Inject(DepartmentsService)
    private readonly departments: DepartmentsService,
    @Inject(DataSource) private readonly dataSource: DataSource,
  ) {}

  async listAdminSessions(
    principal: AuthenticatedPrincipal,
    query: AdminSessionListQuery,
  ): Promise<AdminSessionListResult> {
    const activeSessions = await this.sessions.listActiveSessions();
    if (!activeSessions.length) {
      return { records: [], total: 0 };
    }
    const userMap = await this.users.findByIds(
      activeSessions.map((session) => session.userId),
    );
    const roleMap = await this.access.findByIds(
      Array.from(userMap.values(), (user) => user.roleId),
    );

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
    const existing = await this.sessions.findById(sessionId);
    const revoked = await this.sessions.revokeAnyById(sessionId);
    if (!revoked) {
      throw new AppError({
        status: 404,
        code: ERROR_CODES.SESSION_NOT_FOUND,
        message: '会话不存在或已失效',
      });
    }
    if (existing && existing.userId !== principal.user.id) {
      await this.inbox.sendSecurityNotification(
        existing.userId,
        '设备会话已被管理员下线',
        `管理员 ${principal.user.displayName} 已将您的一个登录会话（IP: ${existing.ipAddress}）强制下线。如非预期操作，请及时修改密码。`,
        '/notifications',
      );
    }
    await this.audit.recordBestEffort({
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

  private attachRoleAndDepartment(
    user: UserRecord,
    roleMap: Map<string, RoleRecord>,
    deptMap: Map<string, DepartmentRecord>,
  ): AdminUserListItem {
    const role = roleMap.get(user.roleId);
    const dept = user.departmentId ? deptMap.get(user.departmentId) : undefined;
    return {
      ...user,
      roleCode: role?.code ?? '',
      roleName: role?.name ?? '',
      isSuperAdmin: role ? this.access.isSuperAdminRole(role) : false,
      departmentName: dept?.name ?? null,
    };
  }

  async listUsers(
    query: UserListQuery & {
      readonly departmentId?: string;
      readonly includeSubDepartments?: boolean;
    },
    actor?: AuthenticatedPrincipal,
  ): Promise<{ records: readonly AdminUserListItem[]; total: number }> {
    const scope = actor
      ? await this.dataScope.resolveDataScope(actor)
      : undefined;
    if (scope && query.departmentId) checkDepartment(scope, query.departmentId);
    const departmentIds = query.unassignedOnly
      ? undefined
      : query.departmentId
        ? query.includeSubDepartments === false
          ? [query.departmentId]
          : await this.departments.getSubtreeIds([query.departmentId])
        : undefined;
    const result = await this.users.listUsers({
      ...query,
      userIds: scope?.userIds,
      departmentIds,
    });
    const [roleMap, deptMap] = await Promise.all([
      this.access.findByIds(result.records.map((u) => u.roleId)),
      this.departments.findByIds(
        result.records
          .map((u) => u.departmentId)
          .filter((id): id is string => Boolean(id)),
      ),
    ]);
    return {
      records: result.records.map((user) =>
        this.attachRoleAndDepartment(user, roleMap, deptMap),
      ),
      total: result.total,
    };
  }

  async getUser(id: string): Promise<AdminUserListItem> {
    const user = await this.users.findById(id);
    if (!user) {
      throw new AppError({
        status: 404,
        code: ERROR_CODES.USER_NOT_FOUND,
        message: '用户不存在',
      });
    }
    const [roleMap, deptMap] = await Promise.all([
      this.access.findByIds([user.roleId]),
      user.departmentId
        ? this.departments.findByIds([user.departmentId])
        : Promise.resolve(new Map<string, DepartmentRecord>()),
    ]);
    return this.attachRoleAndDepartment(user, roleMap, deptMap);
  }

  async importUsers(body: unknown, actor: AuthenticatedPrincipal) {
    // AI modified: valid rows and their audit summary commit together; row conflicts use savepoints.
    return this.dataSource.transaction(async (manager) => {
      const report = await importRows(body, 'username', async (row) => {
        const username = importText(row, 'username', 64);
        const displayName = importText(row, 'displayName', 64);
        const roleCode = importText(row, 'roleCode', 64);
        const departmentCode = importText(row, 'departmentCode', 64, false);
        const email = importText(row, 'email', 254, false);
        if (
          !/^[\p{L}\p{N}_.@-]+$/u.test(username) ||
          (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
        )
          throw new AppError({
            status: 400,
            code: ERROR_CODES.VALIDATION_FAILED,
            message: '用户名或邮箱格式无效',
          });
        const roleId = await this.access.idForCode(roleCode, manager);
        const departmentId = departmentCode
          ? await this.departments.idForCode(departmentCode, manager)
          : null;
        if (!roleId || (departmentCode && !departmentId))
          throw new AppError({
            status: 400,
            code: ERROR_CODES.INVALID_REFERENCE,
            message: !roleId ? '角色编码不存在' : '部门编码不存在',
          });
        const issued = await this.createAdminUser(
          {
            username,
            displayName,
            roleId,
            departmentId,
            email: email || null,
            enabled: importEnabled(row),
          },
          undefined,
          manager,
        );
        // AI modified: temporary passwords are returned once to the creating admin, never copied into audit records.
        return {
          username,
          temporaryPassword: issued.temporaryPassword,
          tempPasswordExpiresAt: issued.user.tempPasswordExpiresAt!,
        };
      });
      await this.audit.record(
        {
          actorUserId: actor.user.id,
          actorUsername: actor.user.username,
          action: 'users.batch_import',
          status: 'success',
          targetType: 'user',
          detail: { created: report.created, failed: report.failed },
        },
        manager,
      );
      return report;
    });
  }

  async createAdminUser(
    input: {
      username: string;
      displayName: string;
      email: string | null;
      roleId: string;
      departmentId?: string | null;
      enabled: boolean;
    },
    actor?: AuthenticatedPrincipal,
    batchManager?: EntityManager,
  ): Promise<CreateAdminUserResult> {
    const temporaryPassword = generateTemporaryPassword();
    const passwordHash = await hashPassword(temporaryPassword);
    const expiresAt = new Date(Date.now() + TEMP_PASSWORD_TTL_MS);

    const { user, role, department } = await (
      batchManager ?? this.dataSource.manager
    ).transaction(async (manager) => {
      const lockedRole = await this.access.findByIdForUpdate(
        input.roleId,
        manager,
      );
      if (!lockedRole) {
        throw new AppError({
          status: 400,
          code: ERROR_CODES.ROLE_NOT_FOUND,
          message: '所选角色不存在',
          fieldErrors: { roleId: '所选角色不存在' },
        });
      }
      let resolvedDepartment: DepartmentRecord | null = null;
      if (input.departmentId) {
        resolvedDepartment = await this.departments.findById(
          input.departmentId,
          manager,
        );
        if (!resolvedDepartment) {
          throw new AppError({
            status: 400,
            code: ERROR_CODES.DEPARTMENT_NOT_FOUND,
            message: '所选部门不存在',
            fieldErrors: { departmentId: '所选部门不存在' },
          });
        }
      }
      const created = await this.users.createUser(
        {
          username: input.username,
          displayName: input.displayName,
          email: input.email,
          roleId: lockedRole.id,
          departmentId: resolvedDepartment?.id ?? null,
          enabled: input.enabled,
          passwordHash,
          mustChangePassword: true,
          tempPasswordExpiresAt: expiresAt,
        },
        manager,
      );
      if (actor) {
        await this.audit.record(
          {
            actorUserId: actor.user.id,
            actorUsername: actor.user.username,
            actorDisplayName: actor.user.displayName,
            action: 'admin.user_created',
            targetType: 'user',
            targetId: created.id,
            targetLabel: `${created.displayName} (${created.username})`,
            status: 'success',
            ipAddress: actor.session.ipAddress,
            userAgent: actor.session.userAgent,
            detail: {
              roleCode: lockedRole.code,
              departmentId: created.departmentId,
              enabled: created.enabled,
            },
          },
          manager,
        );
      }
      return {
        user: created,
        role: lockedRole,
        department: resolvedDepartment,
      };
    });

    const roleMap = new Map([[role.id, role]]);
    const deptMap = department
      ? new Map([[department.id, department]])
      : new Map<string, DepartmentRecord>();
    const attached = this.attachRoleAndDepartment(user, roleMap, deptMap);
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
      departmentId?: string | null;
      enabled: boolean;
    },
  ): Promise<AdminUserListItem> {
    const { updated, role, department } = await this.dataSource.transaction(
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
            code: ERROR_CODES.ROLE_NOT_FOUND,
            message: '所选角色不存在',
            fieldErrors: { roleId: '所选角色不存在' },
          });
        }
        let resolvedDepartment: DepartmentRecord | null = null;
        if (input.departmentId) {
          resolvedDepartment = await this.departments.findById(
            input.departmentId,
            manager,
          );
          if (!resolvedDepartment) {
            throw new AppError({
              status: 400,
              code: ERROR_CODES.DEPARTMENT_NOT_FOUND,
              message: '所选部门不存在',
              fieldErrors: { departmentId: '所选部门不存在' },
            });
          }
        }
        const target = await this.users.findByIdForUpdate(targetId, manager);
        if (!target) {
          throw new AppError({
            status: 404,
            code: ERROR_CODES.USER_NOT_FOUND,
            message: '用户不存在',
          });
        }

        const isSelf = actor.user.id === target.id;
        const wasSuperAdmin = target.roleId === superAdminRole.id;
        const willBeSuperAdmin = nextRole.id === superAdminRole.id;

        if (isSelf && (!input.enabled || !willBeSuperAdmin)) {
          throw new AppError({
            status: 409,
            code: ERROR_CODES.SELF_MODIFICATION_FORBIDDEN,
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
              code: ERROR_CODES.LAST_SUPER_ADMIN,
              message: '系统至少需要保留一个启用的超级管理员',
            });
          }
        }

        const saved = await this.users.updateUser(
          target.id,
          {
            displayName: input.displayName,
            email: input.email,
            roleId: input.roleId,
            departmentId:
              input.departmentId === undefined
                ? target.departmentId
                : (resolvedDepartment?.id ?? null),
            enabled: input.enabled,
          },
          manager,
        );
        if (!input.enabled) {
          await this.sessions.revokeAllForUser(target.id, new Date(), manager);
        }
        const finalDept =
          saved.departmentId && saved.departmentId === resolvedDepartment?.id
            ? resolvedDepartment
            : saved.departmentId
              ? await this.departments.findById(saved.departmentId, manager)
              : null;
        await this.audit.record(
          {
            actorUserId: actor.user.id,
            actorUsername: actor.user.username,
            actorDisplayName: actor.user.displayName,
            action: 'admin.user_updated',
            targetType: 'user',
            targetId: saved.id,
            targetLabel: `${saved.displayName} (${saved.username})`,
            status: 'success',
            ipAddress: actor.session.ipAddress,
            userAgent: actor.session.userAgent,
            detail: {
              roleCode: nextRole.code,
              departmentId: saved.departmentId,
              enabled: saved.enabled,
            },
          },
          manager,
        );
        return { updated: saved, role: nextRole, department: finalDept };
      },
    );

    const roleMap = new Map([[role.id, role]]);
    const deptMap = department
      ? new Map([[department.id, department]])
      : new Map<string, DepartmentRecord>();
    return this.attachRoleAndDepartment(updated, roleMap, deptMap);
  }

  async resetUserPassword(
    targetId: string,
    actor?: AuthenticatedPrincipal,
  ): Promise<ResetPasswordResult> {
    // AI modified: administrative reset revokes every session, including the caller's.
    if (actor?.user.id === targetId) {
      throw new AppError({
        status: 409,
        code: ERROR_CODES.SELF_MODIFICATION_FORBIDDEN,
        message: '请在个人中心修改自己的密码',
      });
    }
    const temporaryPassword = generateTemporaryPassword();
    const passwordHash = await hashPassword(temporaryPassword);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + TEMP_PASSWORD_TTL_MS);

    const target = await this.dataSource.transaction(async (manager) => {
      const found = await this.users.findByIdForUpdate(targetId, manager);
      if (!found) {
        throw new AppError({
          status: 404,
          code: ERROR_CODES.USER_NOT_FOUND,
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
      // AI modified: retain the enrolled user’s fallback when the authenticator device is lost.
      await manager.update(
        AccountFactor,
        { userId: found.id, totpSecret: IsNull() },
        { recoveryHash: null },
      );
      await this.sessions.revokeAllForUser(found.id, now, manager);
      if (actor) {
        await this.audit.record(
          {
            actorUserId: actor.user.id,
            actorUsername: actor.user.username,
            actorDisplayName: actor.user.displayName,
            action: 'admin.password_reset',
            targetType: 'user',
            targetId: found.id,
            targetLabel: `${found.displayName} (${found.username})`,
            status: 'success',
            ipAddress: actor.session.ipAddress,
            userAgent: actor.session.userAgent,
          },
          manager,
        );
      }
      return found;
    });

    if (actor) {
      await this.inbox.sendSecurityNotification(
        target.id,
        '账号密码已被管理员重置',
        `管理员 ${actor.user.displayName} 已重置您的登录密码，所有历史会话已下线。请在 24 小时内使用临时密码登录并修改为新密码。`,
        '/notifications',
      );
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
        code: ERROR_CODES.SELF_MODIFICATION_FORBIDDEN,
        message: '超级管理员不能删除自己',
      });
    }
    await this.dataSource.transaction(async (manager) => {
      const superAdminRole = await this.access.ensureSuperAdminRole(manager);
      await this.access.findByIdForUpdate(superAdminRole.id, manager);
      const target = await this.users.findByIdForUpdate(targetId, manager);
      if (!target) {
        throw new AppError({
          status: 404,
          code: ERROR_CODES.USER_NOT_FOUND,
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
            code: ERROR_CODES.LAST_SUPER_ADMIN,
            message: '系统至少需要保留一个启用的超级管理员',
          });
        }
      }
      await this.sessions.revokeAllForUser(target.id, new Date(), manager);
      await this.users.deleteUser(target.id, manager);
      await this.audit.record(
        {
          actorUserId: actor.user.id,
          actorUsername: actor.user.username,
          actorDisplayName: actor.user.displayName,
          action: 'admin.user_deleted',
          targetType: 'user',
          targetId: target.id,
          targetLabel: `${target.displayName} (${target.username})`,
          status: 'success',
          ipAddress: actor.session.ipAddress,
          userAgent: actor.session.userAgent,
        },
        manager,
      );
    });
  }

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

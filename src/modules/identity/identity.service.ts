import { importRows, importText, importEnabled } from './batch-import.js';
import { CompletedWrite } from '../../common/completed-write.entity.js';
import { Inject, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource, type EntityManager } from 'typeorm';
import { AppError } from '../../common/app-error.js';
import {
  generateTemporaryPassword,
  hashPassword,
  validatePasswordPolicy,
  verifyPassword,
} from '../../common/password.js';
import { AccessService } from '../access/access.service.js';
import type {
  AppAbility,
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
import { DepartmentsService } from '../departments/departments.service.js';
import type {
  CreateDepartmentInput,
  DepartmentLeaderSummary,
  DepartmentRecord,
  DepartmentReorderDirection,
  DepartmentTreeNode,
  UpdateDepartmentInput,
} from '../departments/departments.types.js';
import { DictsService } from '../dicts/dicts.service.js';
import type {
  CreateDictItemInput,
  CreateDictTypeInput,
  DictItemListQuery,
  DictItemListResult,
  DictItemRecord,
  DictOptionItem,
  DictTypeListQuery,
  DictTypeListResult,
  DictTypeRecord,
  UpdateDictItemInput,
  UpdateDictTypeInput,
} from '../dicts/dicts.types.js';
import { FilesService } from '../files/files.service.js';
import type {
  StoredFileContentResult,
  StoredFileDto,
  StoredFileListQuery,
  StoredFileListResult,
} from '../files/files.types.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import type {
  AnnouncementItemDto,
  AnnouncementListQuery,
  AnnouncementListResult,
  AnnouncementTargetScope,
  NotificationItemDto,
  NotificationListQuery,
  NotificationListResult,
} from '../notifications/notifications.types.js';
import { SettingsService } from '../settings/settings.service.js';
import { siteDefaults, securityDefaults } from '../settings/settings.types.js';
import { ALLOWED_FILE_MIME_TYPES } from '../files/files.types.js';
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
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(AccessService) private readonly access: AccessService,
    @Inject(UsersService) private readonly users: UsersService,
    @Inject(SessionsService) private readonly sessions: SessionsService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(DepartmentsService)
    private readonly departments: DepartmentsService,
    @Inject(DictsService) private readonly dicts: DictsService,
    @Inject(FilesService) private readonly files: FilesService,
    @Inject(NotificationsService)
    private readonly notifications: NotificationsService,
    @InjectPinoLogger(IdentityService.name)
    private readonly logger: PinoLogger,
  ) {}

  async dashboardOverview(principal: AuthenticatedPrincipal, days: 7 | 30) {
    // AI modified: derive scope from the authenticated principal, including the SQL predicate.
    const global = this.hasPermission(principal, 'read', 'AuditLog');
    const activity = await this.audit.activityOverview(
      days,
      global ? null : principal.user.id,
    );
    const [roleDistribution, devices] = await Promise.all([
      global ? this.access.roleDistribution() : [],
      global
        ? []
        : this.sessions.listUserSessions(
            principal.user.id,
            principal.session.id,
          ),
    ]);
    const counts = new Map<string, number>();
    for (const session of devices) {
      const category = /mobile|android|iphone|ipad/i.test(session.userAgent)
        ? 'mobile'
        : 'desktop';
      counts.set(category, (counts.get(category) ?? 0) + 1);
    }
    return {
      scope: global ? 'global' : 'personal',
      ...activity,
      roleDistribution,
      deviceDistribution: Array.from(counts, ([category, count]) => ({
        category,
        count,
      })),
    };
  }
  private settingsDefaults() {
    return {
      site: siteDefaults,
      security: securityDefaults,
      upload: {
        maxFileSizeMb: this.files.getMaxFileSizeBytes() / 1048576,
        allowedMimeTypes: [...ALLOWED_FILE_MIME_TYPES],
      },
    };
  }
  publicSite() {
    return this.settings.publicSite();
  }
  async systemSettings() {
    const defaults = this.settingsDefaults();
    return { settings: await this.settings.read(defaults), defaults };
  }
  async saveSettings(input: unknown, principal: AuthenticatedPrincipal) {
    const defaults = this.settingsDefaults();
    return this.dataSource.transaction(async (manager) => {
      const settings = await this.settings.save(
        input,
        defaults,
        principal.user.id,
        manager,
      );
      await this.audit.record(
        {
          actorUserId: principal.user.id,
          actorUsername: principal.user.username,
          action: 'settings.update',
          status: 'success',
          targetType: 'settings',
        },
        manager,
      );
      return { settings, defaults };
    });
  }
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

  hasWriteReceipt(
    accountId: string,
    operation: string,
    operationId: string,
  ): Promise<boolean> {
    return this.dataSource
      .getRepository(CompletedWrite)
      .existsBy({ accountId, operation, operationId });
  }

  async listAuditLogs(query: AuditLogListQuery): Promise<AuditLogListResult> {
    return this.audit.listLogs(query);
  }

  // --- Data Dictionaries ---

  async listDictOptionsByCode(
    code: string,
  ): Promise<readonly DictOptionItem[]> {
    return this.dicts.listEnabledOptionsByCode(code);
  }

  async listDictTypes(query: DictTypeListQuery): Promise<DictTypeListResult> {
    return this.dicts.listTypes(query);
  }

  async createDictType(
    input: CreateDictTypeInput,
    actor: AuthenticatedPrincipal,
  ): Promise<DictTypeRecord> {
    const created = await this.dicts.createType(input);
    await this.recordAudit({
      actorUserId: actor.user.id,
      actorUsername: actor.user.username,
      actorDisplayName: actor.user.displayName,
      action: 'admin.dict_type_created',
      targetType: 'dict_type',
      targetId: created.id,
      targetLabel: `${created.name} (${created.code})`,
      status: 'success',
      ipAddress: actor.session.ipAddress,
      userAgent: actor.session.userAgent,
      detail: { code: created.code, enabled: created.enabled },
    });
    return created;
  }

  async updateDictType(
    id: string,
    input: UpdateDictTypeInput,
    actor: AuthenticatedPrincipal,
  ): Promise<DictTypeRecord> {
    const updated = await this.dicts.updateType(id, input);
    await this.recordAudit({
      actorUserId: actor.user.id,
      actorUsername: actor.user.username,
      actorDisplayName: actor.user.displayName,
      action: 'admin.dict_type_updated',
      targetType: 'dict_type',
      targetId: updated.id,
      targetLabel: `${updated.name} (${updated.code})`,
      status: 'success',
      ipAddress: actor.session.ipAddress,
      userAgent: actor.session.userAgent,
      detail: { enabled: updated.enabled },
    });
    return updated;
  }

  async deleteDictType(
    id: string,
    actor: AuthenticatedPrincipal,
  ): Promise<void> {
    const deleted = await this.dicts.deleteType(id);
    await this.recordAudit({
      actorUserId: actor.user.id,
      actorUsername: actor.user.username,
      actorDisplayName: actor.user.displayName,
      action: 'admin.dict_type_deleted',
      targetType: 'dict_type',
      targetId: deleted.id,
      targetLabel: `${deleted.name} (${deleted.code})`,
      status: 'success',
      ipAddress: actor.session.ipAddress,
      userAgent: actor.session.userAgent,
    });
  }

  async listDictItems(query: DictItemListQuery): Promise<DictItemListResult> {
    return this.dicts.listItems(query);
  }

  async createDictItem(
    input: CreateDictItemInput,
    actor: AuthenticatedPrincipal,
  ): Promise<DictItemRecord> {
    const created = await this.dicts.createItem(input);
    await this.recordAudit({
      actorUserId: actor.user.id,
      actorUsername: actor.user.username,
      actorDisplayName: actor.user.displayName,
      action: 'admin.dict_item_created',
      targetType: 'dict_item',
      targetId: created.id,
      targetLabel: `${created.label} (${created.value})`,
      status: 'success',
      ipAddress: actor.session.ipAddress,
      userAgent: actor.session.userAgent,
      detail: {
        dictTypeId: created.dictTypeId,
        sortOrder: created.sortOrder,
        color: created.color,
        enabled: created.enabled,
      },
    });
    return created;
  }

  async updateDictItem(
    dictTypeId: string,
    itemId: string,
    input: UpdateDictItemInput,
    actor: AuthenticatedPrincipal,
  ): Promise<DictItemRecord> {
    const updated = await this.dicts.updateItem(dictTypeId, itemId, input);
    await this.recordAudit({
      actorUserId: actor.user.id,
      actorUsername: actor.user.username,
      actorDisplayName: actor.user.displayName,
      action: 'admin.dict_item_updated',
      targetType: 'dict_item',
      targetId: updated.id,
      targetLabel: `${updated.label} (${updated.value})`,
      status: 'success',
      ipAddress: actor.session.ipAddress,
      userAgent: actor.session.userAgent,
      detail: {
        dictTypeId: updated.dictTypeId,
        sortOrder: updated.sortOrder,
        color: updated.color,
        enabled: updated.enabled,
      },
    });
    return updated;
  }

  async deleteDictItem(
    dictTypeId: string,
    itemId: string,
    actor: AuthenticatedPrincipal,
  ): Promise<void> {
    const deleted = await this.dicts.deleteItem(dictTypeId, itemId);
    await this.recordAudit({
      actorUserId: actor.user.id,
      actorUsername: actor.user.username,
      actorDisplayName: actor.user.displayName,
      action: 'admin.dict_item_deleted',
      targetType: 'dict_item',
      targetId: deleted.id,
      targetLabel: `${deleted.label} (${deleted.value})`,
      status: 'success',
      ipAddress: actor.session.ipAddress,
      userAgent: actor.session.userAgent,
      detail: { dictTypeId: deleted.dictTypeId },
    });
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
    return this.toSessionPayload(session, user, role, department?.name ?? null);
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
      idleMinutes: security.sessionIdleTimeoutMinutes,
      rememberDays: security.rememberMeDays,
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
      payload: await this.buildSessionPayload(created.session, user, role),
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
    const existing = await this.sessions.findById(sessionId);
    const revoked = await this.sessions.revokeAnyById(sessionId);
    if (!revoked) {
      throw new AppError({
        status: 404,
        code: 'SESSION_NOT_FOUND',
        message: '会话不存在或已失效',
      });
    }
    if (existing && existing.userId !== principal.user.id) {
      await this.sendSecurityNotification(
        existing.userId,
        '设备会话已被管理员下线',
        `管理员 ${principal.user.displayName} 已将您的一个登录会话（IP: ${existing.ipAddress}）强制下线。如非预期操作，请及时修改密码。`,
        '/notifications',
      );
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
  ): Promise<{ records: readonly AdminUserListItem[]; total: number }> {
    const departmentIds = query.unassignedOnly
      ? undefined
      : query.departmentId
        ? query.includeSubDepartments === false
          ? [query.departmentId]
          : await this.departments.getSubtreeIds([query.departmentId])
        : undefined;
    const result = await this.users.listUsers({
      ...query,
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
        code: 'USER_NOT_FOUND',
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
            code: 'VALIDATION_FAILED',
            message: '用户名或邮箱格式无效',
          });
        const roleId = await this.access.idForCode(roleCode, manager);
        const departmentId = departmentCode
          ? await this.departments.idForCode(departmentCode, manager)
          : null;
        if (!roleId || (departmentCode && !departmentId))
          throw new AppError({
            status: 400,
            code: 'INVALID_REFERENCE',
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
  async importDictItems(
    typeId: string,
    body: unknown,
    actor: AuthenticatedPrincipal,
  ) {
    // AI modified: valid rows and their audit summary commit together; row conflicts use savepoints.
    return this.dataSource.transaction(async (manager) => {
      const report = await importRows(body, 'value', async (row) => {
        const sortOrder = row.sortOrder ?? 0;
        if (
          typeof sortOrder !== 'number' ||
          !Number.isInteger(sortOrder) ||
          Math.abs(sortOrder) > 9999
        )
          throw new AppError({
            status: 400,
            code: 'VALIDATION_FAILED',
            message: '排序须在 -9999 到 9999 之间',
            fieldErrors: { sortOrder: '排序无效' },
          });
        await manager.transaction((rowManager) =>
          this.dicts.createItem(
            {
              dictTypeId: typeId,
              value: importText(row, 'value', 64),
              label: importText(row, 'label', 64),
              description: importText(row, 'remark', 255, false),
              sortOrder,
              color: 'default',
              enabled: importEnabled(row),
            },
            rowManager,
          ),
        );
      });
      await this.audit.record(
        {
          actorUserId: actor.user.id,
          actorUsername: actor.user.username,
          action: 'dicts.batch_import',
          status: 'success',
          targetType: 'dict_type',
          targetId: typeId,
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
          code: 'ROLE_NOT_FOUND',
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
            code: 'DEPARTMENT_NOT_FOUND',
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
        detail: {
          roleCode: role.code,
          departmentId: attached.departmentId,
          enabled: attached.enabled,
        },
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
            code: 'ROLE_NOT_FOUND',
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
              code: 'DEPARTMENT_NOT_FOUND',
              message: '所选部门不存在',
              fieldErrors: { departmentId: '所选部门不存在' },
            });
          }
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
        return { updated: saved, role: nextRole, department: finalDept };
      },
    );

    const roleMap = new Map([[role.id, role]]);
    const deptMap = department
      ? new Map([[department.id, department]])
      : new Map<string, DepartmentRecord>();
    const attached = this.attachRoleAndDepartment(updated, roleMap, deptMap);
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
      detail: {
        roleCode: role.code,
        departmentId: attached.departmentId,
        enabled: attached.enabled,
      },
    });
    return attached;
  }

  async resetUserPassword(
    targetId: string,
    actor?: AuthenticatedPrincipal,
  ): Promise<ResetPasswordResult> {
    // AI modified: administrative reset revokes every session, including the caller's.
    if (actor?.user.id === targetId) {
      throw new AppError({
        status: 409,
        code: 'SELF_MODIFICATION_FORBIDDEN',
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
      await this.sendSecurityNotification(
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

  // --- Notifications & Announcements ---

  private async sendSecurityNotification(
    userId: string,
    title: string,
    content: string,
    linkUrl: string | null = null,
  ): Promise<void> {
    try {
      await this.notifications.sendDirectNotification({
        userId,
        category: 'security',
        title,
        content,
        linkUrl,
        senderName: 'System',
      });
    } catch (error) {
      this.logger.warn(
        { event: 'notification.security_send_failed', userId, error },
        'Failed to deliver security notification',
      );
    }
  }

  async getUnreadNotificationCount(
    principal: AuthenticatedPrincipal,
  ): Promise<number> {
    return this.notifications.getUnreadCount(principal.user.id);
  }

  async listUserNotifications(
    principal: AuthenticatedPrincipal,
    query: NotificationListQuery,
  ): Promise<NotificationListResult> {
    return this.notifications.listUserNotifications(principal.user.id, query);
  }

  async markNotificationAsRead(
    principal: AuthenticatedPrincipal,
    id: string,
  ): Promise<NotificationItemDto> {
    return this.notifications.markAsRead(principal.user.id, id);
  }

  async markAllNotificationsAsRead(
    principal: AuthenticatedPrincipal,
  ): Promise<number> {
    return this.notifications.markAllAsRead(principal.user.id);
  }

  async deleteUserNotification(
    principal: AuthenticatedPrincipal,
    id: string,
  ): Promise<void> {
    await this.notifications.deleteUserNotification(principal.user.id, id);
  }

  async listAnnouncementRecipients(
    scope: 'roles' | 'users',
    query: RoleListQuery,
  ) {
    if (scope === 'roles') {
      const { records, total } = await this.access.listRoles(query);
      return {
        records: records.map((role) => ({ value: role.id, label: role.name })),
        total,
      };
    }
    const { records, total } = await this.users.listUsers({
      ...query,
      enabledOnly: true,
    });
    return {
      records: records.map((user) => ({
        value: user.id,
        label: `${user.displayName} (${user.username})`,
      })),
      total,
    };
  }

  async listAnnouncements(
    query: AnnouncementListQuery,
  ): Promise<AnnouncementListResult> {
    return this.notifications.listAnnouncements(query);
  }

  async publishAnnouncement(
    input: {
      readonly operationId?: string;
      readonly title: string;
      readonly content: string;
      readonly category: string;
      readonly targetScope: AnnouncementTargetScope;
      readonly targetIds: readonly string[];
      readonly linkUrl?: string | null;
    },
    actor: AuthenticatedPrincipal,
  ): Promise<AnnouncementItemDto> {
    let recipientUserIds: readonly string[];
    if (input.targetScope === 'all') {
      recipientUserIds = await this.users.listEnabledUserIds();
    } else if (input.targetScope === 'roles') {
      recipientUserIds = await this.users.listEnabledUserIds({
        roleIds: input.targetIds,
      });
    } else if (input.targetScope === 'departments') {
      const subtreeIds = await this.departments.getSubtreeIds(input.targetIds);
      recipientUserIds = await this.users.listEnabledUserIds({
        departmentIds: subtreeIds,
      });
    } else {
      recipientUserIds = await this.users.listEnabledUserIds({
        userIds: input.targetIds,
      });
    }

    const publication = await this.notifications.publishAnnouncement({
      operationId: input.operationId,
      title: input.title,
      content: input.content,
      category: input.category,
      targetScope: input.targetScope,
      targetIds: input.targetIds,
      linkUrl: input.linkUrl ?? null,
      senderId: actor.user.id,
      senderName: actor.user.displayName,
      recipientUserIds,
    });

    const created = publication.saved;
    if (!publication.created) return created;
    await this.recordAudit({
      actorUserId: actor.user.id,
      actorUsername: actor.user.username,
      actorDisplayName: actor.user.displayName,
      action: 'admin.announcement_published',
      targetType: 'announcement',
      targetId: created.id,
      targetLabel: created.title,
      status: 'success',
      ipAddress: actor.session.ipAddress,
      userAgent: actor.session.userAgent,
      detail: {
        category: created.category,
        targetScope: created.targetScope,
        recipientCount: created.recipientCount,
      },
    });
    return created;
  }

  async deleteAnnouncement(
    id: string,
    actor: AuthenticatedPrincipal,
  ): Promise<void> {
    const deleted = await this.notifications.deleteAnnouncement(id);
    await this.recordAudit({
      actorUserId: actor.user.id,
      actorUsername: actor.user.username,
      actorDisplayName: actor.user.displayName,
      action: 'admin.announcement_deleted',
      targetType: 'announcement',
      targetId: deleted.id,
      targetLabel: deleted.title,
      status: 'success',
      ipAddress: actor.session.ipAddress,
      userAgent: actor.session.userAgent,
      detail: {
        category: deleted.category,
        recipientCount: deleted.recipientCount,
      },
    });
  }

  // --- Files Storage ---

  async uploadFile(
    input: {
      readonly operationId?: string;
      readonly originalName: string;
      readonly mimeType: string;
      readonly buffer: Buffer;
      readonly category?: string;
    },
    principal: AuthenticatedPrincipal,
  ): Promise<StoredFileDto> {
    const policy = await this.settings.readGroup(
      'upload',
      this.settingsDefaults().upload,
    );
    if (!policy.allowedMimeTypes.includes(input.mimeType.toLowerCase()))
      throw new AppError({
        status: 400,
        code: 'FILE_TYPE_NOT_ALLOWED',
        message: '系统设置不允许此文件类型',
      });
    if (input.buffer.length > policy.maxFileSizeMb * 1048576)
      throw new AppError({
        status: 413,
        code: 'FILE_TOO_LARGE',
        message: '文件超过系统设置的上传上限',
      });
    return this.files.uploadFile({
      operationId: input.operationId,
      originalName: input.originalName,
      mimeType: input.mimeType,
      buffer: input.buffer,
      category: input.category,
      uploaderId: principal.user.id,
      uploaderName: principal.user.displayName,
    });
  }

  async listStoredFiles(
    query: StoredFileListQuery,
  ): Promise<StoredFileListResult> {
    return this.files.listFiles(query);
  }

  async getStoredFileContent(id: string): Promise<StoredFileContentResult> {
    return this.files.getFileContent(id);
  }

  async deleteStoredFile(
    id: string,
    actor: AuthenticatedPrincipal,
  ): Promise<void> {
    const deleted = await this.files.deleteFile(id);
    await this.recordAudit({
      actorUserId: actor.user.id,
      actorUsername: actor.user.username,
      actorDisplayName: actor.user.displayName,
      action: 'admin.file_deleted',
      targetType: 'file',
      targetId: deleted.id,
      targetLabel: deleted.originalName,
      status: 'success',
      ipAddress: actor.session.ipAddress,
      userAgent: actor.session.userAgent,
      detail: {
        mimeType: deleted.mimeType,
        sizeBytes: deleted.sizeBytes,
        sha256: deleted.sha256,
      },
    });
  }

  // --- Departments ---

  private toLeaderSummary(user: UserRecord): DepartmentLeaderSummary {
    return {
      id: user.id,
      username: user.username,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl,
    };
  }

  async listDepartmentTree(
    options: { readonly enabledOnly?: boolean } = {},
  ): Promise<readonly DepartmentTreeNode[]> {
    const [all, userCountByDeptId] = await Promise.all([
      this.departments.listAll(options),
      this.users.countByDepartmentIds(),
    ]);
    const leaderIds = all
      .map((item) => item.leaderUserId)
      .filter((id): id is string => Boolean(id));
    const leaderUsers = await this.users.findByIds(leaderIds);
    const leaderMap = new Map<string, DepartmentLeaderSummary>();
    for (const [userId, user] of leaderUsers) {
      leaderMap.set(userId, this.toLeaderSummary(user));
    }
    return this.departments.buildTree(all, userCountByDeptId, leaderMap);
  }

  async createDepartment(
    input: CreateDepartmentInput,
    actor: AuthenticatedPrincipal,
  ): Promise<DepartmentRecord> {
    let leader: DepartmentLeaderSummary | null = null;
    let resolvedLeaderName = input.leaderName;
    if (input.leaderUserId) {
      const leaderUser = await this.users.findById(input.leaderUserId);
      if (!leaderUser) {
        throw new AppError({
          status: 400,
          code: 'LEADER_USER_NOT_FOUND',
          message: '所选部门负责人不存在',
          fieldErrors: { leaderUserId: '所选部门负责人不存在' },
        });
      }
      leader = this.toLeaderSummary(leaderUser);
      resolvedLeaderName = leaderUser.displayName;
    } else if (input.leaderUserId === null) {
      resolvedLeaderName = '';
    }

    const created = await this.departments.createDepartment({
      ...input,
      leaderName: resolvedLeaderName,
    });
    await this.recordAudit({
      actorUserId: actor.user.id,
      actorUsername: actor.user.username,
      actorDisplayName: actor.user.displayName,
      action: 'admin.department_created',
      targetType: 'department',
      targetId: created.id,
      targetLabel: `${created.name} (${created.code})`,
      status: 'success',
      ipAddress: actor.session.ipAddress,
      userAgent: actor.session.userAgent,
      detail: {
        parentId: created.parentId,
        leaderUserId: created.leaderUserId,
        enabled: created.enabled,
      },
    });
    return { ...created, leader };
  }

  async updateDepartment(
    id: string,
    input: UpdateDepartmentInput,
    actor: AuthenticatedPrincipal,
  ): Promise<DepartmentRecord> {
    let leader: DepartmentLeaderSummary | null = null;
    let resolvedLeaderName = input.leaderName;
    if (input.leaderUserId) {
      const leaderUser = await this.users.findById(input.leaderUserId);
      if (!leaderUser) {
        throw new AppError({
          status: 400,
          code: 'LEADER_USER_NOT_FOUND',
          message: '所选部门负责人不存在',
          fieldErrors: { leaderUserId: '所选部门负责人不存在' },
        });
      }
      leader = this.toLeaderSummary(leaderUser);
      resolvedLeaderName = leaderUser.displayName;
    } else if (input.leaderUserId === null) {
      resolvedLeaderName = '';
    }

    const updated = await this.departments.updateDepartment(id, {
      ...input,
      leaderName: resolvedLeaderName,
    });
    if (!leader && updated.leaderUserId) {
      const existingLeader = await this.users.findById(updated.leaderUserId);
      leader = existingLeader ? this.toLeaderSummary(existingLeader) : null;
    }
    await this.recordAudit({
      actorUserId: actor.user.id,
      actorUsername: actor.user.username,
      actorDisplayName: actor.user.displayName,
      action: 'admin.department_updated',
      targetType: 'department',
      targetId: updated.id,
      targetLabel: `${updated.name} (${updated.code})`,
      status: 'success',
      ipAddress: actor.session.ipAddress,
      userAgent: actor.session.userAgent,
      detail: {
        parentId: updated.parentId,
        leaderUserId: updated.leaderUserId,
        enabled: updated.enabled,
      },
    });
    return { ...updated, leader };
  }

  async transferDepartmentMembers(
    input: {
      readonly userIds: readonly string[];
      readonly targetDepartmentId: string | null;
    },
    actor: AuthenticatedPrincipal,
  ): Promise<{
    readonly updatedCount: number;
    readonly targetDepartmentId: string | null;
    readonly targetDepartmentName: string | null;
  }> {
    const uniqueIds = Array.from(
      new Set(input.userIds.map((id) => id.trim()).filter(Boolean)),
    );
    if (!uniqueIds.length || uniqueIds.length > 100) {
      throw new AppError({
        status: 400,
        code: 'VALIDATION_FAILED',
        message: '请选择 1 至 100 名成员进行部门调整',
      });
    }

    const { updatedCount, targetDepartment } =
      await this.dataSource.transaction(async (manager) => {
        let resolvedDepartment: DepartmentRecord | null = null;
        if (input.targetDepartmentId !== null) {
          resolvedDepartment = await this.departments.findById(
            input.targetDepartmentId,
            manager,
          );
          if (!resolvedDepartment) {
            throw new AppError({
              status: 400,
              code: 'DEPARTMENT_NOT_FOUND',
              message: '目标部门不存在',
            });
          }
        }
        const foundUsers = await this.users.findByIds(uniqueIds, manager);
        if (foundUsers.size !== uniqueIds.length) {
          throw new AppError({
            status: 404,
            code: 'USER_NOT_FOUND',
            message: '部分所选用户不存在',
          });
        }
        const count = await this.users.updateUsersDepartment(
          uniqueIds,
          resolvedDepartment?.id ?? null,
          manager,
        );
        return { updatedCount: count, targetDepartment: resolvedDepartment };
      });

    await this.recordAudit({
      actorUserId: actor.user.id,
      actorUsername: actor.user.username,
      actorDisplayName: actor.user.displayName,
      action: 'admin.department_members_transferred',
      targetType: 'department',
      targetId: targetDepartment?.id ?? 'unassigned',
      targetLabel: targetDepartment
        ? `${targetDepartment.name} (${targetDepartment.code})`
        : '未分配部门',
      status: 'success',
      ipAddress: actor.session.ipAddress,
      userAgent: actor.session.userAgent,
      detail: {
        userIds: uniqueIds,
        updatedCount,
        targetDepartmentId: targetDepartment?.id ?? null,
      },
    });

    return {
      updatedCount,
      targetDepartmentId: targetDepartment?.id ?? null,
      targetDepartmentName: targetDepartment?.name ?? null,
    };
  }

  async reorderDepartment(
    id: string,
    direction: DepartmentReorderDirection,
    actor: AuthenticatedPrincipal,
  ): Promise<DepartmentRecord> {
    const updated = await this.dataSource.transaction((manager) =>
      this.departments.reorderDepartment(id, direction, manager),
    );
    await this.recordAudit({
      actorUserId: actor.user.id,
      actorUsername: actor.user.username,
      actorDisplayName: actor.user.displayName,
      action: 'admin.department_reordered',
      targetType: 'department',
      targetId: updated.id,
      targetLabel: `${updated.name} (${updated.code})`,
      status: 'success',
      ipAddress: actor.session.ipAddress,
      userAgent: actor.session.userAgent,
      detail: { direction, sortOrder: updated.sortOrder },
    });
    return updated;
  }

  async deleteDepartment(
    id: string,
    actor: AuthenticatedPrincipal,
  ): Promise<void> {
    const assignedUsers = await this.users.countByDepartmentId(id);
    if (assignedUsers > 0) {
      throw new AppError({
        status: 409,
        code: 'DEPARTMENT_IN_USE',
        message: '该部门仍有关联用户，请先调整用户部门后再删除',
      });
    }
    const deleted = await this.departments.deleteDepartment(id);
    await this.recordAudit({
      actorUserId: actor.user.id,
      actorUsername: actor.user.username,
      actorDisplayName: actor.user.displayName,
      action: 'admin.department_deleted',
      targetType: 'department',
      targetId: deleted.id,
      targetLabel: `${deleted.name} (${deleted.code})`,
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

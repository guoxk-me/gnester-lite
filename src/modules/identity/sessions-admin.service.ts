import { ERROR_CODES } from '../../common/error-codes.js';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AppError } from '../../common/app-error.js';
import { AccessService } from '../access/access.service.js';
import { AuditService } from '../audit/audit.service.js';
import { SessionsService } from '../sessions/sessions.service.js';
import { UsersService } from '../users/users.service.js';
import type {
  AdminSessionListItem,
  AdminSessionListQuery,
  AdminSessionListResult,
  AuthenticatedPrincipal,
} from './identity.types.js';
import { NotificationDeliveryService } from './notification-delivery.service.js';

// AI modified: session revocation keeps its audit and notification steps together.
@Injectable()
export class SessionsAdminService {
  constructor(
    @Inject(SessionsService) private readonly sessions: SessionsService,
    @Inject(UsersService) private readonly users: UsersService,
    @Inject(AccessService) private readonly access: AccessService,
    @Optional()
    @Inject(NotificationDeliveryService)
    private readonly inbox: NotificationDeliveryService | undefined,
    @Inject(AuditService) private readonly audit: AuditService,
    @InjectPinoLogger(SessionsAdminService.name)
    private readonly logger: PinoLogger,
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
      await this.inbox?.sendSecurityNotification(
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
}

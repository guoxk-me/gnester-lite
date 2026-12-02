import { NotificationStreamService } from './notification-stream.service.js';
import { checkDepartment, checkOwner } from './data-scope.js';
import { Inject, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AccessService } from '../access/access.service.js';
import type { RoleListQuery } from '../access/access.types.js';
import { AuditService } from '../audit/audit.service.js';
import { DepartmentsService } from '../departments/departments.service.js';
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
import { UsersService } from '../users/users.service.js';
import type { AuthenticatedPrincipal } from './identity.types.js';
import { DataScopeService } from './data-scope.service.js';

@Injectable()
export class NotificationsAdminService {
  constructor(
    @Inject(NotificationStreamService)
    private readonly stream: NotificationStreamService,
    @Inject(NotificationsService)
    private readonly notifications: NotificationsService,
    @InjectPinoLogger(NotificationsAdminService.name)
    private readonly logger: PinoLogger,
    @Inject(DataScopeService) private readonly dataScope: DataScopeService,
    @Inject(AccessService) private readonly access: AccessService,
    @Inject(UsersService) private readonly users: UsersService,
    @Inject(DepartmentsService)
    private readonly departments: DepartmentsService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async sendSecurityNotification(
    userId: string,
    title: string,
    content: string,
    linkUrl: string | null = null,
  ): Promise<void> {
    try {
      const notification = await this.notifications.sendDirectNotification({
        userId,
        category: 'security',
        title,
        content,
        linkUrl,
        senderName: 'System',
      });
      this.stream.unreadChanged([userId], {
        id: notification.id,
        title,
        category: notification.category,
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
    const notification = await this.notifications.markAsRead(
      principal.user.id,
      id,
    );
    this.stream.unreadChanged([principal.user.id]);
    return notification;
  }

  async markAllNotificationsAsRead(
    principal: AuthenticatedPrincipal,
  ): Promise<number> {
    const updated = await this.notifications.markAllAsRead(principal.user.id);
    if (updated) this.stream.unreadChanged([principal.user.id]);
    return updated;
  }

  async deleteUserNotification(
    principal: AuthenticatedPrincipal,
    id: string,
  ): Promise<void> {
    await this.notifications.deleteUserNotification(principal.user.id, id);
    this.stream.unreadChanged([principal.user.id]);
  }

  async listAnnouncementRecipients(
    scope: 'roles' | 'users',
    query: RoleListQuery,
    actor: AuthenticatedPrincipal,
  ) {
    const allowed = await this.dataScope.resolveDataScope(actor);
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
      userIds: allowed.userIds,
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
    actor: AuthenticatedPrincipal,
  ): Promise<AnnouncementListResult> {
    return this.notifications.listAnnouncements(
      query,
      (await this.dataScope.resolveDataScope(actor)).userIds,
    );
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
    const scope = await this.dataScope.resolveDataScope(actor);
    if (input.targetScope === 'departments')
      for (const id of input.targetIds) checkDepartment(scope, id);
    if (input.targetScope === 'users')
      for (const id of input.targetIds) checkOwner(scope.userIds, id);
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

    const allowedRecipients = scope.userIds
      ? recipientUserIds.filter((id) => scope.userIds!.includes(id))
      : recipientUserIds;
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
      recipientUserIds: allowedRecipients,
    });

    const created = publication.saved;
    if (!publication.created) return created;
    // AI modified: publish exactly once after the transaction commits and only to its recipients.
    this.stream.unreadChanged(allowedRecipients, {
      id: created.id,
      title: created.title,
      category: created.category,
    });
    await this.audit.recordBestEffort({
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
    const deleted = await this.notifications.deleteAnnouncement(
      id,
      (await this.dataScope.resolveDataScope(actor)).userIds,
    );
    this.stream.unreadChanged(deleted.unreadRecipients);
    await this.audit.recordBestEffort({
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
}

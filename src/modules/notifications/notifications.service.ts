import { ERROR_CODES } from '../../common/error-codes.js';
import { createHash } from 'node:crypto';
import { completeWrite } from '../../common/complete-write.js';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager, type Repository } from 'typeorm';
import { AppError } from '../../common/app-error.js';
import { AnnouncementEntity } from './announcement.entity.js';
import type {
  AnnouncementItemDto,
  AnnouncementListQuery,
  AnnouncementListResult,
  NotificationItemDto,
  NotificationListQuery,
  NotificationListResult,
  PublishAnnouncementInput,
  SendDirectNotificationInput,
} from './notifications.types.js';
import { UserNotificationEntity } from './user-notification.entity.js';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

function toNotificationDto(
  entity: UserNotificationEntity,
): NotificationItemDto {
  return {
    id: entity.id,
    announcementId: entity.announcementId,
    category: entity.category,
    title: entity.title,
    content: entity.content,
    linkUrl: entity.linkUrl,
    senderName: entity.senderName,
    isRead: entity.isRead,
    readAt: entity.readAt ? entity.readAt.toISOString() : null,
    createdAt: entity.createdAt.toISOString(),
  };
}

function toAnnouncementDto(
  entity: AnnouncementEntity,
  readCount: number,
): AnnouncementItemDto {
  return {
    id: entity.id,
    title: entity.title,
    content: entity.content,
    category: entity.category,
    targetScope: entity.targetScope,
    targetIds: Array.isArray(entity.targetIds) ? entity.targetIds : [],
    linkUrl: entity.linkUrl,
    senderId: entity.senderId,
    senderName: entity.senderName,
    recipientCount: entity.recipientCount,
    readCount,
    createdAt: entity.createdAt.toISOString(),
  };
}

@Injectable()
export class NotificationsService {
  constructor(
    @Inject(DataSource)
    private readonly dataSource: DataSource,
  ) {}

  private announcementsRepo(
    manager?: EntityManager,
  ): Repository<AnnouncementEntity> {
    return (manager ?? this.dataSource.manager).getRepository(
      AnnouncementEntity,
    );
  }

  private notificationsRepo(
    manager?: EntityManager,
  ): Repository<UserNotificationEntity> {
    return (manager ?? this.dataSource.manager).getRepository(
      UserNotificationEntity,
    );
  }

  async getUnreadCount(userId: string): Promise<number> {
    if (!isUuid(userId)) return 0;
    return this.notificationsRepo().count({
      where: { userId, isRead: false },
    });
  }

  async listUserNotifications(
    userId: string,
    query: NotificationListQuery,
  ): Promise<NotificationListResult> {
    if (!isUuid(userId)) {
      return { records: [], total: 0, unreadCount: 0 };
    }

    const qb = this.notificationsRepo()
      .createQueryBuilder('notification')
      .where('notification.user_id = :userId', { userId });

    if (query.status === 'unread') {
      qb.andWhere('notification.is_read = false');
    } else if (query.status === 'read') {
      qb.andWhere('notification.is_read = true');
    }

    const category = query.category?.trim();
    if (category) {
      qb.andWhere('notification.category = :category', { category });
    }

    const keyword = query.keyword?.trim();
    if (keyword) {
      qb.andWhere(
        '(notification.title ILIKE :pattern OR notification.content ILIKE :pattern)',
        { pattern: `%${keyword}%` },
      );
    }

    const skip = (query.page - 1) * query.pageSize;
    qb.orderBy('notification.is_read', 'ASC')
      .addOrderBy('notification.created_at', 'DESC')
      .skip(skip)
      .take(query.pageSize);

    const [[rows, total], unreadCount] = await Promise.all([
      qb.getManyAndCount(),
      this.getUnreadCount(userId),
    ]);

    return {
      records: rows.map(toNotificationDto),
      total,
      unreadCount,
    };
  }

  async markAsRead(userId: string, id: string): Promise<NotificationItemDto> {
    if (!isUuid(userId) || !isUuid(id)) {
      throw new AppError({
        status: 404,
        code: ERROR_CODES.NOTIFICATION_NOT_FOUND,
        message: '通知不存在',
      });
    }

    const entity = await this.notificationsRepo().findOne({
      where: { id, userId },
    });
    if (!entity) {
      throw new AppError({
        status: 404,
        code: ERROR_CODES.NOTIFICATION_NOT_FOUND,
        message: '通知不存在',
      });
    }

    if (!entity.isRead) {
      entity.isRead = true;
      entity.readAt = new Date();
      await this.notificationsRepo().save(entity);
    }

    return toNotificationDto(entity);
  }

  async markAllAsRead(userId: string): Promise<number> {
    if (!isUuid(userId)) return 0;
    const result = await this.notificationsRepo()
      .createQueryBuilder()
      .update(UserNotificationEntity)
      .set({ isRead: true, readAt: () => 'now()' })
      .where('user_id = :userId AND is_read = false', { userId })
      .execute();
    return result.affected ?? 0;
  }

  async deleteUserNotification(userId: string, id: string): Promise<void> {
    if (!isUuid(userId) || !isUuid(id)) {
      throw new AppError({
        status: 404,
        code: ERROR_CODES.NOTIFICATION_NOT_FOUND,
        message: '通知不存在',
      });
    }

    const result = await this.notificationsRepo().delete({ id, userId });
    if (!result.affected) {
      throw new AppError({
        status: 404,
        code: ERROR_CODES.NOTIFICATION_NOT_FOUND,
        message: '通知不存在',
      });
    }
  }

  async sendDirectNotification(
    input: SendDirectNotificationInput,
  ): Promise<NotificationItemDto> {
    const repo = this.notificationsRepo();
    const entity = repo.create({
      userId: input.userId,
      announcementId: null,
      category: input.category,
      title: input.title,
      content: input.content,
      linkUrl: input.linkUrl ?? null,
      senderName: input.senderName ?? 'System',
      isRead: false,
      readAt: null,
    });
    const saved = await repo.save(entity);
    return toNotificationDto(saved);
  }

  async listAnnouncements(
    query: AnnouncementListQuery,
    allowedIds?: readonly string[],
  ): Promise<AnnouncementListResult> {
    const qb = this.announcementsRepo().createQueryBuilder('announcement');
    if (allowedIds)
      qb.andWhere('announcement.sender_id=ANY(:allowedIds)', { allowedIds });

    const category = query.category?.trim();
    if (category) {
      qb.andWhere('announcement.category = :category', { category });
    }

    const keyword = query.keyword?.trim();
    if (keyword) {
      qb.andWhere(
        '(announcement.title ILIKE :pattern OR announcement.content ILIKE :pattern)',
        { pattern: `%${keyword}%` },
      );
    }

    const skip = (query.page - 1) * query.pageSize;
    qb.orderBy('announcement.created_at', 'DESC')
      .skip(skip)
      .take(query.pageSize);

    const [rows, total] = await qb.getManyAndCount();
    if (!rows.length) {
      return { records: [], total };
    }

    const ids = rows.map((row) => row.id);
    const readStats = await this.notificationsRepo()
      .createQueryBuilder('notification')
      .select('notification.announcement_id', 'announcementId')
      .addSelect('COUNT(*)::int', 'readCount')
      .where('notification.announcement_id IN (:...ids)', { ids })
      .andWhere('notification.is_read = true')
      .groupBy('notification.announcement_id')
      .getRawMany<{ announcementId: string; readCount: number | string }>();

    const readCountById = new Map<string, number>();
    for (const stat of readStats) {
      readCountById.set(stat.announcementId, Number(stat.readCount) || 0);
    }

    return {
      records: rows.map((row) =>
        toAnnouncementDto(row, readCountById.get(row.id) ?? 0),
      ),
      total,
    };
  }

  async publishAnnouncement(
    input: PublishAnnouncementInput,
  ): Promise<{ saved: AnnouncementItemDto; created: boolean }> {
    const uniqueRecipients = Array.from(
      new Set(input.recipientUserIds.filter((id) => isUuid(id))),
    );
    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify([
          input.title,
          input.content,
          input.category,
          input.targetScope,
          [...new Set(input.targetIds)].sort(),
          input.linkUrl ?? null,
        ]),
      )
      .digest('hex');
    return this.dataSource.transaction(async (manager) => {
      const announcementRepo = manager.getRepository(AnnouncementEntity);
      const notificationRepo = manager.getRepository(UserNotificationEntity);

      return completeWrite(
        manager,
        input.senderId,
        'publish-announcement',
        input.operationId,
        fingerprint,
        async (id) => {
          const existing = await announcementRepo.findOneBy({ id });
          return existing
            ? toAnnouncementDto(
                existing,
                await notificationRepo.countBy({
                  announcementId: id,
                  isRead: true,
                }),
              )
            : null;
        },
        async () => {
          if (!uniqueRecipients.length) {
            throw new AppError({
              status: 400,
              code: ERROR_CODES.ANNOUNCEMENT_NO_RECIPIENTS,
              message: '未匹配到可接收该公告的活跃用户',
            });
          }

          const announcement = announcementRepo.create({
            title: input.title,
            content: input.content,
            category: input.category,
            targetScope: input.targetScope,
            targetIds: [...input.targetIds],
            linkUrl: input.linkUrl ?? null,
            senderId: input.senderId,
            senderName: input.senderName,
            recipientCount: uniqueRecipients.length,
          });
          const persisted = await announcementRepo.save(announcement);

          const inboxRows = uniqueRecipients.map((userId) =>
            notificationRepo.create({
              userId,
              announcementId: persisted.id,
              category: persisted.category,
              title: persisted.title,
              content: persisted.content,
              linkUrl: persisted.linkUrl,
              senderName: persisted.senderName,
              isRead: false,
              readAt: null,
            }),
          );
          await notificationRepo.save(inboxRows, { chunk: 200 });
          return toAnnouncementDto(persisted, 0);
        },
      );
    });
  }

  async deleteAnnouncement(
    id: string,
    allowedIds?: readonly string[],
  ): Promise<AnnouncementItemDto & { unreadRecipients: string[] }> {
    if (!isUuid(id)) {
      throw new AppError({
        status: 404,
        code: ERROR_CODES.ANNOUNCEMENT_NOT_FOUND,
        message: '公告不存在',
      });
    }

    return this.dataSource.transaction(async (manager) => {
      const announcements = manager.getRepository(AnnouncementEntity);
      const existing = await announcements.findOne({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!existing) {
        throw new AppError({
          status: 404,
          code: ERROR_CODES.ANNOUNCEMENT_NOT_FOUND,
          message: '公告不存在',
        });
      }

      if (
        allowedIds &&
        (!existing.senderId || !allowedIds.includes(existing.senderId))
      )
        throw new AppError({
          status: 403,
          code: ERROR_CODES.DATA_SCOPE_DENIED,
          message: '无权删除此公告',
        });
      // AI modified: capture the affected inboxes before cascading deletes remove their recipient rows.
      const recipients = await manager
        .getRepository(UserNotificationEntity)
        .find({
          where: { announcementId: id, isRead: false },
          select: { userId: true },
        });
      await announcements.delete({ id });
      return {
        ...toAnnouncementDto(existing, 0),
        unreadRecipients: recipients.map((recipient) => recipient.userId),
      };
    });
  }
}

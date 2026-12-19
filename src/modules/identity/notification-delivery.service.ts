import { Inject, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { NotificationsService } from '../notifications/notifications.service.js';
import { NotificationStreamService } from './notification-stream.service.js';

// AI modified: only direct delivery is shared with accounts and exports, never inbox administration.
@Injectable()
export class NotificationDeliveryService {
  constructor(
    @Inject(NotificationStreamService)
    private readonly stream: NotificationStreamService,
    @Inject(NotificationsService)
    private readonly notifications: NotificationsService,
    @InjectPinoLogger(NotificationDeliveryService.name)
    private readonly logger: PinoLogger,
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

  async sendExportNotification(userId: string, completed: boolean) {
    const notice = await this.notifications.sendDirectNotification({
      userId,
      category: 'system',
      title: completed ? '资源清单已生成' : '资源清单生成失败',
      content: '请前往任务中心查看。',
      linkUrl: '/system/tasks',
    });
    this.stream.unreadChanged([userId], notice);
  }
}

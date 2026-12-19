import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AccessModule } from '../access/access.module.js';
import { AuditDataModule } from '../audit/audit-data.module.js';
import { DepartmentsDataModule } from '../departments/departments-data.module.js';
import { UsersDataModule } from '../users/users-data.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { NotificationStreamService } from '../identity/notification-stream.service.js';
import { NotificationsAdminService } from '../identity/notifications-admin.service.js';
import { NotificationDeliveryService } from '../identity/notification-delivery.service.js';
import { AnnouncementEntity } from './announcement.entity.js';
import { UserNotificationEntity } from './user-notification.entity.js';
import { NotificationsService } from './notifications.service.js';
import { NotificationsController } from './notifications.controller.js';

// AI modified: consumers can opt into delivery without importing the inbox and its HTTP routes.
@Global()
@Module({
  imports: [
    TypeOrmModule.forFeature([AnnouncementEntity, UserNotificationEntity]),
    IdentityModule,
    AccessModule,
    UsersDataModule,
    DepartmentsDataModule,
    AuditDataModule,
  ],
  controllers: [NotificationsController],
  providers: [
    NotificationsService,
    NotificationStreamService,
    NotificationsAdminService,
    NotificationDeliveryService,
  ],
  exports: [NotificationDeliveryService],
})
export class NotificationsModule {}

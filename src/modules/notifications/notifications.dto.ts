import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ANNOUNCEMENT_TARGET_SCOPES,
  type AnnouncementTargetScope,
  type NotificationItemDto,
  type AnnouncementItemDto,
  type NotificationListResult,
} from './notifications.types.js';

// AI modified: describe the HTTP payload independently of persistence and controller validation.
export class NotificationDto implements NotificationItemDto {
  @ApiProperty({ type: String })
  id!: string;
  @ApiProperty({ type: String, nullable: true })
  announcementId!: string | null;
  @ApiProperty({ type: String })
  category!: string;
  @ApiProperty({ type: String })
  title!: string;
  @ApiProperty({ type: String })
  content!: string;
  @ApiProperty({ type: String, nullable: true })
  linkUrl!: string | null;
  @ApiProperty({ type: String })
  senderName!: string;
  @ApiProperty({ type: Boolean })
  isRead!: boolean;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  readAt!: string | null;
  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: string;
}

export class NotificationsDto implements NotificationListResult {
  @ApiProperty({ type: () => [NotificationDto] })
  records!: NotificationDto[];
  @ApiProperty({ type: Number })
  total!: number;
  @ApiProperty({ type: Number })
  unreadCount!: number;
}

export class AnnouncementDto implements AnnouncementItemDto {
  @ApiProperty({ type: String })
  id!: string;
  @ApiProperty({ type: String })
  title!: string;
  @ApiProperty({ type: String })
  content!: string;
  @ApiProperty({ type: String })
  category!: string;
  @ApiProperty({ enum: ANNOUNCEMENT_TARGET_SCOPES })
  targetScope!: AnnouncementTargetScope;
  @ApiProperty({ type: [String] })
  targetIds!: string[];
  @ApiProperty({ type: String, nullable: true })
  linkUrl!: string | null;
  @ApiProperty({ type: String, nullable: true })
  senderId!: string | null;
  @ApiProperty({ type: String })
  senderName!: string;
  @ApiProperty({ type: Number })
  recipientCount!: number;
  @ApiProperty({ type: Number })
  readCount!: number;
  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: string;
}

export class PublishAnnouncementDto {
  @ApiProperty({ type: String })
  title!: string;
  @ApiProperty({ type: String })
  content!: string;
  @ApiPropertyOptional({ type: String })
  category?: string;
  @ApiPropertyOptional({
    enum: ANNOUNCEMENT_TARGET_SCOPES,
    description:
      '未指定目标时默认发送给全部可见用户。指定目标时须选择 users、roles 或 departments。',
  })
  targetScope?: AnnouncementTargetScope;
  @ApiPropertyOptional({
    type: [String],
    description:
      '定向发送时至少提供一个对应范围的 UUID。全员发送时必须为空或省略。',
  })
  targetIds?: string[];
  @ApiPropertyOptional({ type: String, nullable: true })
  linkUrl?: string | null;
}

export class RecipientOptionDto {
  @ApiProperty({ type: String })
  value!: string;
  @ApiProperty({ type: String })
  label!: string;
}

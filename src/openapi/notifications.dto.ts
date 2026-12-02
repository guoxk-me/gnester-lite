import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

// AI modified: describe the HTTP payload independently of persistence and controller validation.
export class NotificationDto {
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

export class NotificationsDto {
  @ApiProperty({ type: () => [NotificationDto] })
  records!: NotificationDto[];
  @ApiProperty({ type: Number })
  total!: number;
  @ApiProperty({ type: Number })
  unreadCount!: number;
}

export class AnnouncementDto {
  @ApiProperty({ type: String })
  id!: string;
  @ApiProperty({ type: String })
  title!: string;
  @ApiProperty({ type: String })
  content!: string;
  @ApiProperty({ type: String })
  category!: string;
  @ApiProperty({ enum: ['all', 'roles', 'departments', 'users'] })
  targetScope!: 'all' | 'roles' | 'departments' | 'users';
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
  @ApiPropertyOptional({ enum: ['all', 'roles', 'departments', 'users'] })
  targetScope?: 'all' | 'roles' | 'departments' | 'users';
  @ApiPropertyOptional({ type: [String] })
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

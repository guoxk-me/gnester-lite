export const ANNOUNCEMENT_TARGET_SCOPES = [
  'all',
  'roles',
  'departments',
  'users',
] as const;

export type AnnouncementTargetScope =
  (typeof ANNOUNCEMENT_TARGET_SCOPES)[number];

export type NotificationReadStatusFilter = 'all' | 'unread' | 'read';

export interface NotificationItemDto {
  readonly id: string;
  readonly announcementId: string | null;
  readonly category: string;
  readonly title: string;
  readonly content: string;
  readonly linkUrl: string | null;
  readonly senderName: string;
  readonly isRead: boolean;
  readonly readAt: string | null;
  readonly createdAt: string;
}

export interface NotificationListQuery {
  readonly status?: NotificationReadStatusFilter;
  readonly category?: string;
  readonly keyword?: string;
  readonly page: number;
  readonly pageSize: number;
}

export interface NotificationListResult {
  readonly records: readonly NotificationItemDto[];
  readonly total: number;
  readonly unreadCount: number;
}

export interface AnnouncementItemDto {
  readonly id: string;
  readonly title: string;
  readonly content: string;
  readonly category: string;
  readonly targetScope: AnnouncementTargetScope;
  readonly targetIds: readonly string[];
  readonly linkUrl: string | null;
  readonly senderId: string | null;
  readonly senderName: string;
  readonly recipientCount: number;
  readonly readCount: number;
  readonly createdAt: string;
}

export interface AnnouncementListQuery {
  readonly category?: string;
  readonly keyword?: string;
  readonly page: number;
  readonly pageSize: number;
}

export interface AnnouncementListResult {
  readonly records: readonly AnnouncementItemDto[];
  readonly total: number;
}

export interface PublishAnnouncementInput {
  readonly operationId?: string;
  readonly title: string;
  readonly content: string;
  readonly category: string;
  readonly targetScope: AnnouncementTargetScope;
  readonly targetIds: readonly string[];
  readonly linkUrl?: string | null;
  readonly senderId: string | null;
  readonly senderName: string;
  readonly recipientUserIds: readonly string[];
}

export interface SendDirectNotificationInput {
  readonly userId: string;
  readonly category: string;
  readonly title: string;
  readonly content: string;
  readonly linkUrl?: string | null;
  readonly senderName?: string;
}

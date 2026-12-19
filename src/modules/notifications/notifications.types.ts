import type { Page, Pagination } from '../../common/pagination.js';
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

export interface NotificationListQuery extends Pagination {
  readonly status?: NotificationReadStatusFilter;
  readonly category?: string;
  readonly keyword?: string;
}

export interface NotificationListResult extends Page<NotificationItemDto> {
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

export interface AnnouncementListQuery extends Pagination {
  readonly category?: string;
  readonly keyword?: string;
}

export type AnnouncementListResult = Page<AnnouncementItemDto>;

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

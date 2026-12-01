import { ApiTags } from '@nestjs/swagger';
import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { readOperationId } from '../../common/complete-write.js';
import { AppError } from '../../common/app-error.js';
import {
  RequirePermission,
  SkipSessionActivity,
} from '../../common/auth-decorators.js';
import {
  ANNOUNCEMENT_TARGET_SCOPES,
  type AnnouncementTargetScope,
  type NotificationReadStatusFilter,
} from '../notifications/notifications.types.js';
import { IdentityService } from './identity.service.js';
import type { AuthenticatedRequest } from './identity.types.js';

const SCOPE_SET = new Set<string>(ANNOUNCEMENT_TARGET_SCOPES);

function parsePositiveInt(
  raw: string | undefined,
  fallback: number,
  max: number,
): number {
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1) return fallback;
  return Math.min(parsed, max);
}

function parseReadStatus(
  raw: string | undefined,
): NotificationReadStatusFilter {
  if (raw === 'unread' || raw === 'read') return raw;
  return 'all';
}

function parseStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter(Boolean);
}

@ApiTags('notifications')
@Controller('api')
export class NotificationsController {
  constructor(
    @Inject(IdentityService) private readonly identity: IdentityService,
  ) {}

  // --- Personal Inbox (any authenticated user) ---

  @Get('notifications')
  async listMyNotifications(
    @Req() request: AuthenticatedRequest,
    @Query('status') status?: string,
    @Query('category') category?: string,
    @Query('keyword') keyword?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    const result = await this.identity.listUserNotifications(
      request.principal!,
      {
        status: parseReadStatus(status),
        category: category?.trim() || undefined,
        keyword: keyword?.trim() || undefined,
        page: parsePositiveInt(page, 1, 10_000),
        pageSize: parsePositiveInt(pageSize, 20, 100),
      },
    );
    return { data: result };
  }

  @SkipSessionActivity()
  @Get('notifications/unread-count')
  async unreadCount(@Req() request: AuthenticatedRequest) {
    const unreadCount = await this.identity.getUnreadNotificationCount(
      request.principal!,
    );
    return { data: { unreadCount } };
  }

  @Post('notifications/read-all')
  async markAllAsRead(@Req() request: AuthenticatedRequest) {
    const updated = await this.identity.markAllNotificationsAsRead(
      request.principal!,
    );
    return { data: { updated } };
  }

  @Post('notifications/:id/read')
  async markAsRead(
    @Param('id') id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    const record = await this.identity.markNotificationAsRead(
      request.principal!,
      id,
    );
    return { data: record };
  }

  @Delete('notifications/:id')
  async deleteNotification(
    @Param('id') id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    await this.identity.deleteUserNotification(request.principal!, id);
    return { data: { deleted: true } };
  }

  // Return only picker labels and IDs to announcement managers.
  @RequirePermission('manage', 'Announcement')
  @Get('admin/announcements/recipients/:scope')
  async listRecipients(
    @Param('scope') scope: string,
    @Query('keyword') keyword?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    if (scope !== 'users' && scope !== 'roles') {
      throw new AppError({
        status: 400,
        code: 'INVALID_SCOPE',
        message: '请选择角色或用户',
      });
    }
    const recipients = await this.identity.listAnnouncementRecipients(scope, {
      keyword: keyword?.trim(),
      page: parsePositiveInt(page, 1, 10_000),
      pageSize: parsePositiveInt(pageSize, 20, 100),
    });
    return { data: recipients };
  }

  @RequirePermission('manage', 'Announcement')
  @Get('admin/announcements')
  async listAnnouncements(
    @Query('category') category?: string,
    @Query('keyword') keyword?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    const result = await this.identity.listAnnouncements({
      category: category?.trim() || undefined,
      keyword: keyword?.trim() || undefined,
      page: parsePositiveInt(page, 1, 10_000),
      pageSize: parsePositiveInt(pageSize, 20, 100),
    });
    return { data: result };
  }

  @RequirePermission('manage', 'Announcement')
  @Post('admin/announcements')
  async publishAnnouncement(
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest,
  ) {
    const input =
      typeof body === 'object' && body !== null
        ? (body as Record<string, unknown>)
        : {};
    const title = typeof input.title === 'string' ? input.title.trim() : '';
    const content =
      typeof input.content === 'string' ? input.content.trim() : '';
    const category =
      typeof input.category === 'string' && input.category.trim()
        ? input.category.trim()
        : 'announcement';
    const rawScope =
      typeof input.targetScope === 'string' ? input.targetScope.trim() : 'all';
    const targetScope: AnnouncementTargetScope = SCOPE_SET.has(rawScope)
      ? (rawScope as AnnouncementTargetScope)
      : 'all';
    const targetIds = parseStringArray(input.targetIds);
    const linkUrl =
      typeof input.linkUrl === 'string' && input.linkUrl.trim()
        ? input.linkUrl.trim()
        : null;

    const fieldErrors: Record<string, string> = {};
    if (!title || title.length > 120) {
      fieldErrors.title = '公告标题不能为空且不超过 120 个字符';
    }
    if (!content || content.length > 5000) {
      fieldErrors.content = '公告内容不能为空且不超过 5000 个字符';
    }
    if (category.length > 64) {
      fieldErrors.category = '通知分类长度不能超过 64 个字符';
    }
    if (targetScope !== 'all' && !targetIds.length) {
      fieldErrors.targetIds =
        targetScope === 'roles'
          ? '请至少选择一个目标角色'
          : targetScope === 'departments'
            ? '请至少选择一个目标部门'
            : '请至少选择一个目标用户';
    }
    if (linkUrl && (!linkUrl.startsWith('/') || linkUrl.length > 255)) {
      fieldErrors.linkUrl = '站内链接须以 / 开头且不超过 255 个字符';
    }
    if (Object.keys(fieldErrors).length) {
      throw new AppError({
        status: 400,
        code: 'VALIDATION_FAILED',
        message: '公告参数校验未通过',
        fieldErrors,
      });
    }

    const created = await this.identity.publishAnnouncement(
      {
        title,
        content,
        category,
        targetScope,
        targetIds,
        linkUrl,
        operationId: readOperationId(request.get('X-Operation-Id')),
      },
      request.principal!,
    );
    return { data: created };
  }

  @RequirePermission('manage', 'Announcement')
  @Delete('admin/announcements/:id')
  async deleteAnnouncement(
    @Param('id') id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    await this.identity.deleteAnnouncement(id, request.principal!);
    return { data: { deleted: true } };
  }
}

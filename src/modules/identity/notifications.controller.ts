import { ApiData } from '../../openapi/admin-response.js';
import {
  AnnouncementDto,
  NotificationDto,
  NotificationsDto,
  PublishAnnouncementDto,
  RecipientOptionDto,
} from '../../openapi/notifications.dto.js';
import { parseCookies, SESSION_COOKIE_NAME } from '../../common/tokens.js';
import { NotificationStreamService } from './notification-stream.service.js';
import {
  ApiBody,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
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
  Sse,
} from '@nestjs/common';
import { readOperationId } from '../../common/complete-write.js';
import { AppError } from '../../common/app-error.js';
import {
  RequirePermission,
  SkipSessionActivity,
  SkipAuthContext,
} from '../../common/auth-decorators.js';
import {
  ANNOUNCEMENT_TARGET_SCOPES,
  type AnnouncementTargetScope,
  type NotificationReadStatusFilter,
} from '../notifications/notifications.types.js';
import { NotificationsAdminService } from './notifications-admin.service.js';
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
    @Inject(NotificationStreamService)
    private readonly stream: NotificationStreamService,
    @Inject(NotificationsAdminService)
    private readonly inbox: NotificationsAdminService,
  ) {}

  @SkipSessionActivity()
  @SkipAuthContext()
  @ApiOperation({ security: [{ session: [] }] })
  @ApiQuery({ name: 'authContext', required: true, type: String })
  @ApiOkResponse({
    description:
      'unread_updated events carry unreadCount and an optional latest notification',
    content: { 'text/event-stream': { schema: { type: 'string' } } },
  })
  @Sse('notifications/stream')
  streamInbox(
    @Req() request: AuthenticatedRequest,
    @Query('authContext') authContext?: string,
  ) {
    const principal = request.principal!;
    // AI modified: EventSource cannot send the ordinary auth-context header.
    if (authContext !== principal.session.authContext) {
      throw new AppError({
        status: 409,
        code: 'AUTH_CONTEXT_MISMATCH',
        message: '登录状态已变化，请重新进入',
      });
    }
    return this.stream.open(
      principal.session,
      parseCookies(request.headers.cookie)[SESSION_COOKIE_NAME]!,
    );
  }

  // --- Personal Inbox (any authenticated user) ---

  // AI modified: a live event can refresh the open inbox without any user interaction.
  @SkipSessionActivity()
  @Get('notifications')
  @ApiData(NotificationsDto)
  @ApiQuery({ name: 'status', required: false, type: String })
  @ApiQuery({ name: 'category', required: false, type: String })
  @ApiQuery({ name: 'keyword', required: false, type: String })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'pageSize', required: false, type: Number })
  async listMyNotifications(
    @Req() request: AuthenticatedRequest,
    @Query('status') status?: string,
    @Query('category') category?: string,
    @Query('keyword') keyword?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    const result = await this.inbox.listUserNotifications(request.principal!, {
      status: parseReadStatus(status),
      category: category?.trim() || undefined,
      keyword: keyword?.trim() || undefined,
      page: parsePositiveInt(page, 1, 10_000),
      pageSize: parsePositiveInt(pageSize, 20, 100),
    });
    return { data: result };
  }

  @SkipSessionActivity()
  @Get('notifications/unread-count')
  @ApiData({
    type: 'object',
    required: ['unreadCount'],
    properties: { unreadCount: { type: 'integer' } },
  })
  async unreadCount(@Req() request: AuthenticatedRequest) {
    const unreadCount = await this.inbox.getUnreadNotificationCount(
      request.principal!,
    );
    return { data: { unreadCount } };
  }

  @Post('notifications/read-all')
  @ApiData(
    {
      type: 'object',
      required: ['updated'],
      properties: { updated: { type: 'integer' } },
    },
    201,
  )
  async markAllAsRead(@Req() request: AuthenticatedRequest) {
    const updated = await this.inbox.markAllNotificationsAsRead(
      request.principal!,
    );
    return { data: { updated } };
  }

  @Post('notifications/:id/read')
  @ApiData(NotificationDto, 201)
  async markAsRead(
    @Param('id') id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    const record = await this.inbox.markNotificationAsRead(
      request.principal!,
      id,
    );
    return { data: record };
  }

  @Delete('notifications/:id')
  @ApiData({
    type: 'object',
    required: ['deleted'],
    properties: { deleted: { type: 'boolean' } },
  })
  async deleteNotification(
    @Param('id') id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    await this.inbox.deleteUserNotification(request.principal!, id);
    return { data: { deleted: true } };
  }

  // Return only picker labels and IDs to announcement managers.
  @RequirePermission('manage', 'Announcement')
  @Get('admin/announcements/recipients/:scope')
  @ApiData(RecipientOptionDto, 200, 'page')
  @ApiQuery({ name: 'keyword', required: false, type: String })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'pageSize', required: false, type: Number })
  async listRecipients(
    @Req() request: AuthenticatedRequest,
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
    const recipients = await this.inbox.listAnnouncementRecipients(
      scope,
      {
        keyword: keyword?.trim(),
        page: parsePositiveInt(page, 1, 10_000),
        pageSize: parsePositiveInt(pageSize, 20, 100),
      },
      request.principal!,
    );
    return { data: recipients };
  }

  @RequirePermission('manage', 'Announcement')
  @Get('admin/announcements')
  @ApiData(AnnouncementDto, 200, 'page')
  @ApiQuery({ name: 'category', required: false, type: String })
  @ApiQuery({ name: 'keyword', required: false, type: String })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'pageSize', required: false, type: Number })
  async listAnnouncements(
    @Req() request: AuthenticatedRequest,
    @Query('category') category?: string,
    @Query('keyword') keyword?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    const result = await this.inbox.listAnnouncements(
      {
        category: category?.trim() || undefined,
        keyword: keyword?.trim() || undefined,
        page: parsePositiveInt(page, 1, 10_000),
        pageSize: parsePositiveInt(pageSize, 20, 100),
      },
      request.principal!,
    );
    return { data: result };
  }

  @RequirePermission('manage', 'Announcement')
  @ApiHeader({
    name: 'X-Operation-Id',
    required: false,
    schema: {
      type: 'string',
      format: 'uuid',
      description: 'UUID v4 for retrying the same write.',
    },
  })
  @Post('admin/announcements')
  @ApiData(AnnouncementDto, 201)
  @ApiBody({ type: PublishAnnouncementDto })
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

    const created = await this.inbox.publishAnnouncement(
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
  @ApiData({
    type: 'object',
    required: ['deleted'],
    properties: { deleted: { type: 'boolean' } },
  })
  async deleteAnnouncement(
    @Param('id') id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    await this.inbox.deleteAnnouncement(id, request.principal!);
    return { data: { deleted: true } };
  }
}

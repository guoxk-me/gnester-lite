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
import {
  ApiBody,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { AppError } from '../../common/app-error.js';
import {
  RequirePermission,
  SkipAuthContext,
  SkipSessionActivity,
} from '../../common/auth-decorators.js';
import { ERROR_CODES } from '../../common/error-codes.js';
import { ParseUuidParamPipe } from '../../common/parse-uuid-param.pipe.js';
import { schemaPipe } from '../../common/schema-validation.pipe.js';
import {
  parseOptionalText,
  parsePagination,
} from '../../common/request-parsers.js';
import { parseCookies, SESSION_COOKIE_NAME } from '../../common/tokens.js';
import { ApiData } from '../../openapi/admin-response.js';
import {
  AnnouncementDto,
  NotificationDto,
  NotificationsDto,
  PublishAnnouncementDto,
  RecipientOptionDto,
} from '../../openapi/notifications.dto.js';
import type { NotificationReadStatusFilter } from '../notifications/notifications.types.js';
import { CurrentPrincipal, OperationId } from './identity-param.decorators.js';
import {
  type PublishAnnouncementPayload,
  publishAnnouncementSchema,
} from './identity.schemas.js';
import type {
  AuthenticatedPrincipal,
  AuthenticatedRequest,
} from './identity.types.js';
import { NotificationStreamService } from './notification-stream.service.js';
import { NotificationsAdminService } from './notifications-admin.service.js';

function parseReadStatus(
  raw: string | undefined,
): NotificationReadStatusFilter {
  if (raw === 'unread' || raw === 'read') return raw;
  return 'all';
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
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Req() request: AuthenticatedRequest,
    @Query('authContext') authContext?: string,
  ) {
    // AI modified: EventSource cannot send the ordinary auth-context header.
    if (authContext !== principal.session.authContext) {
      throw new AppError({
        status: 409,
        code: ERROR_CODES.AUTH_CONTEXT_MISMATCH,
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
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query('status') status?: string,
    @Query('category') category?: string,
    @Query('keyword') keyword?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    const result = await this.inbox.listUserNotifications(principal, {
      status: parseReadStatus(status),
      category: parseOptionalText(category),
      keyword: parseOptionalText(keyword),
      ...parsePagination({ page, pageSize }),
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
  async unreadCount(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const unreadCount = await this.inbox.getUnreadNotificationCount(principal);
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
  async markAllAsRead(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const updated = await this.inbox.markAllNotificationsAsRead(principal);
    return { data: { updated } };
  }

  @Post('notifications/:id/read')
  @ApiData(NotificationDto, 201)
  async markAsRead(
    @Param('id', ParseUuidParamPipe) id: string,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    const record = await this.inbox.markNotificationAsRead(principal, id);
    return { data: record };
  }

  @Delete('notifications/:id')
  @ApiData({
    type: 'object',
    required: ['deleted'],
    properties: { deleted: { type: 'boolean' } },
  })
  async deleteNotification(
    @Param('id', ParseUuidParamPipe) id: string,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    await this.inbox.deleteUserNotification(principal, id);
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
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('scope') scope: string,
    @Query('keyword') keyword?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    if (scope !== 'users' && scope !== 'roles') {
      throw new AppError({
        status: 400,
        code: ERROR_CODES.INVALID_SCOPE,
        message: '请选择角色或用户',
      });
    }
    const recipients = await this.inbox.listAnnouncementRecipients(
      scope,
      {
        keyword: keyword?.trim(),
        ...parsePagination({ page, pageSize }),
      },
      principal,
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
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query('category') category?: string,
    @Query('keyword') keyword?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    const result = await this.inbox.listAnnouncements(
      {
        category: parseOptionalText(category),
        keyword: parseOptionalText(keyword),
        ...parsePagination({ page, pageSize }),
      },
      principal,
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
    @Body(schemaPipe(publishAnnouncementSchema))
    input: PublishAnnouncementPayload,
    @OperationId() operationId: string | undefined,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    const created = await this.inbox.publishAnnouncement(
      { ...input, operationId },
      principal,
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
    @Param('id', ParseUuidParamPipe) id: string,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    await this.inbox.deleteAnnouncement(id, principal);
    return { data: { deleted: true } };
  }
}

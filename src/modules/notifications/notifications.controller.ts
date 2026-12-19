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
import { parseCookies, SESSION_COOKIE_NAME } from '../../common/tokens.js';
import {
  ApiPagination,
  ApiData,
  ApiDeleted,
} from '../../openapi/admin-response.js';
import {
  AnnouncementDto,
  NotificationDto,
  NotificationsDto,
  PublishAnnouncementDto,
  RecipientOptionDto,
} from './notifications.dto.js';
import {
  CurrentPrincipal,
  OperationId,
} from '../identity/identity-param.decorators.js';
import {
  announcementListSchema,
  type AnnouncementFilters,
  recipientsSchema,
  type RecipientFilters,
  inboxSchema,
  type InboxFilters,
  type PublishAnnouncementPayload,
  publishAnnouncementSchema,
} from './notifications.schemas.js';
import type {
  AuthenticatedPrincipal,
  AuthenticatedRequest,
} from '../identity/identity.types.js';
import { NotificationStreamService } from '../identity/notification-stream.service.js';
import { NotificationsAdminService } from '../identity/notifications-admin.service.js';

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
  @ApiPagination()
  @ApiQuery({ name: 'keyword', required: false, type: String })
  @ApiQuery({ name: 'category', required: false, type: String })
  @ApiQuery({ name: 'status', required: false, type: String })
  async listMyNotifications(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query(schemaPipe(inboxSchema)) query: InboxFilters,
  ) {
    return { data: await this.inbox.listUserNotifications(principal, query) };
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
  @ApiDeleted()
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
  @ApiPagination()
  @ApiQuery({ name: 'keyword', required: false, type: String })
  async listRecipients(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('scope') scope: string,
    @Query(schemaPipe(recipientsSchema)) query: RecipientFilters,
  ) {
    if (scope !== 'users' && scope !== 'roles') {
      throw new AppError({
        status: 400,
        code: ERROR_CODES.INVALID_SCOPE,
        message: '请选择角色或用户',
      });
    }
    return {
      data: await this.inbox.listAnnouncementRecipients(
        scope,
        query,
        principal,
      ),
    };
  }

  @RequirePermission('manage', 'Announcement')
  @Get('admin/announcements')
  @ApiData(AnnouncementDto, 200, 'page')
  @ApiPagination()
  @ApiQuery({ name: 'keyword', required: false, type: String })
  @ApiQuery({ name: 'category', required: false, type: String })
  async listAnnouncements(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query(schemaPipe(announcementListSchema)) query: AnnouncementFilters,
  ) {
    return { data: await this.inbox.listAnnouncements(query, principal) };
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
  @ApiDeleted()
  async deleteAnnouncement(
    @Param('id', ParseUuidParamPipe) id: string,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    await this.inbox.deleteAnnouncement(id, principal);
    return { data: { deleted: true } };
  }
}

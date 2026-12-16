import {
  Controller,
  Get,
  Inject,
  Injectable,
  Logger,
  Param,
  Post,
  StreamableFile,
  type BeforeApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';
import { ApiTags, ApiResponse } from '@nestjs/swagger';
import {
  RequirePermission,
  SkipSessionActivity,
} from '../../common/auth-decorators.js';
import { ParseUuidParamPipe } from '../../common/parse-uuid-param.pipe.js';
import { ApiData } from '../../openapi/admin-response.js';
import { BackgroundTasksService } from '../jobs/background-tasks.service.js';
import { FilesService } from '../files/files.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { NotificationStreamService } from './notification-stream.service.js';
import { DataScopeService } from './data-scope.service.js';
import { CurrentPrincipal } from './identity-param.decorators.js';
import type { AuthenticatedPrincipal } from './identity.types.js';

const receipt = { type: 'object', properties: { id: { type: 'string' } } };
@ApiTags('tasks')
@RequirePermission('manage', 'File')
@Controller('api/tasks')
export class BackgroundTasksController {
  constructor(
    @Inject(BackgroundTasksService)
    private readonly tasks: BackgroundTasksService,
    @Inject(DataScopeService) private readonly scope: DataScopeService,
  ) {}
  @Get()
  @SkipSessionActivity()
  @ApiData(
    {
      type: 'object',
      properties: {
        id: { type: 'string' },
        status: { type: 'string' },
        progress: { type: 'number' },
        createdAt: { type: 'string' },
        updatedAt: { type: 'string' },
      },
    },
    200,
    'array',
  )
  async list(@CurrentPrincipal() actor: AuthenticatedPrincipal) {
    return { data: await this.tasks.list(actor.user.id) };
  }
  @Post('resource-export')
  @ApiData(receipt, 201)
  async create(@CurrentPrincipal() actor: AuthenticatedPrincipal) {
    return {
      data: await this.tasks.enqueue(
        actor.user.id,
        (await this.scope.resolveDataScope(actor)).userIds,
      ),
    };
  }
  @Post(':id/retry')
  @ApiData(receipt, 201)
  async retry(
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
    @Param('id', ParseUuidParamPipe) id: string,
  ) {
    return {
      data: await this.tasks.enqueue(
        actor.user.id,
        (await this.scope.resolveDataScope(actor)).userIds,
        id,
      ),
    };
  }
  @Post(':id/cancel')
  @ApiData(receipt, 201)
  async cancel(
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
    @Param('id', ParseUuidParamPipe) id: string,
  ) {
    return { data: await this.tasks.cancel(actor.user.id, id) };
  }
  @Get(':id/download')
  @ApiResponse({
    status: 200,
    content: {
      'application/octet-stream': {
        schema: { type: 'string', format: 'binary' },
      },
    },
  })
  async download(
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
    @Param('id', ParseUuidParamPipe) id: string,
  ) {
    const rows = await this.tasks.download(
      actor.user.id,
      id,
      (await this.scope.resolveDataScope(actor)).userIds,
    );
    return new StreamableFile(Buffer.from(JSON.stringify(rows)), {
      disposition: 'attachment; filename="resources.json"',
      type: 'application/octet-stream',
    });
  }
}

// AI modified: process queued exports independently from scheduled administration jobs.
@Injectable()
export class ResourceExportWorker
  implements OnModuleInit, BeforeApplicationShutdown
{
  private timer?: NodeJS.Timeout;
  private pending?: Promise<void>;
  private nextMaintenance = 0;
  private readonly logger = new Logger(ResourceExportWorker.name);
  constructor(
    @Inject(BackgroundTasksService)
    private readonly tasks: BackgroundTasksService,
    @Inject(FilesService) private readonly files: FilesService,
    @Inject(NotificationStreamService)
    private readonly stream: NotificationStreamService,
    @Inject(NotificationsService)
    private readonly notices: NotificationsService,
  ) {}
  onModuleInit() {
    this.timer = setInterval(() => {
      if (!this.pending)
        this.pending = this.tick()
          .catch(() => this.logger.error('Resource export poll failed'))
          .finally(() => {
            this.pending = undefined;
          });
    }, 3000);
    this.timer.unref();
  }
  async beforeApplicationShutdown() {
    clearInterval(this.timer);
    await this.pending;
  }
  private async tick() {
    if (Date.now() >= this.nextMaintenance) {
      await this.tasks.maintain();
      this.nextMaintenance = Date.now() + 60000;
    }
    const finished = await this.tasks.runNext((allowed, cursor) =>
      this.files.exportPage(allowed, cursor),
    );
    if (finished) {
      const notice = await this.notices.sendDirectNotification({
        userId: finished.ownerId,
        category: 'system',
        title: finished.completed ? '资源清单已生成' : '资源清单生成失败',
        content: '请前往任务中心查看。',
        linkUrl: '/system/tasks',
      });
      this.stream.unreadChanged([finished.ownerId], notice);
    }
  }
}

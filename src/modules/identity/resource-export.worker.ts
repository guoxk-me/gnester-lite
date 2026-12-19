import {
  Inject,
  Injectable,
  Logger,
  Optional,
  type BeforeApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';
import { BackgroundTasksService } from '../tasks/background-tasks.service.js';
import { FilesService } from '../files/files.service.js';
import { NotificationDeliveryService } from './notification-delivery.service.js';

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
    @Optional()
    @Inject(NotificationDeliveryService)
    private readonly inbox: NotificationDeliveryService | undefined,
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
    if (finished)
      await this.inbox?.sendExportNotification(
        finished.ownerId,
        finished.completed,
      );
  }
}

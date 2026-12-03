import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  Logger,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { HttpConfiguration } from '../../config/configuration.js';
import { AuditService } from '../audit/audit.service.js';
import { JobsService } from '../jobs/jobs.service.js';
import type { AuthenticatedRequest } from './identity.types.js';

@Injectable()
export class JobsAdminService
  implements OnModuleInit, BeforeApplicationShutdown
{
  private timer?: NodeJS.Timeout;
  private poll?: Promise<void>;
  private stopping = false;
  private readonly manual = new Set<Promise<unknown>>();
  private readonly logger = new Logger(JobsAdminService.name);
  constructor(
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(ConfigService)
    private readonly config: ConfigService<HttpConfiguration, true>,
  ) {}
  onModuleInit() {
    const policy = this.config.get('scheduler', { infer: true });
    if (!policy.enabled) return;
    this.timer = setInterval(() => {
      if (!this.poll && !this.stopping)
        this.poll = this.tick()
          .catch(() => this.logger.error('Scheduled jobs poll failed'))
          .finally(() => {
            this.poll = undefined;
          });
    }, policy.pollIntervalMs);
    this.timer.unref();
  }
  private async tick() {
    for (const job of await this.jobs.findDueJobs()) {
      if (this.stopping) break;
      await this.jobs.execute(job.id, job.nextRunAt);
    }
  }
  async beforeApplicationShutdown() {
    this.stopping = true;
    clearInterval(this.timer);
    await Promise.allSettled([this.poll, ...this.manual]);
  }
  private actor(req: AuthenticatedRequest) {
    const { id, username, displayName } = req.principal!.user;
    return {
      id,
      username,
      displayName,
      ipAddress: req.ip ?? '',
      userAgent: req.get('user-agent') ?? '',
    };
  }
  update(id: string, body: unknown, req: AuthenticatedRequest) {
    const actor = this.actor(req);
    return this.jobs.updateJob(id, body, async (manager, job, detail) => {
      await this.audit.record(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorDisplayName: actor.displayName,
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
          action: 'admin.job_updated',
          targetType: 'scheduled_job',
          targetId: id,
          targetLabel: job.code,
          status: 'success',
          detail,
        },
        manager,
      );
    });
  }
  async run(id: string, req: AuthenticatedRequest) {
    const actor = this.actor(req);
    const execution = this.jobs.execute(
      id,
      null,
      actor,
      async (manager, job, detail) => {
        await this.audit.record(
          {
            actorUserId: actor.id,
            actorUsername: actor.username,
            actorDisplayName: actor.displayName,
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
            action: 'admin.job_triggered',
            targetType: 'scheduled_job',
            targetId: id,
            targetLabel: job.code,
            status: 'success',
            detail,
          },
          manager,
        );
      },
    );
    this.manual.add(execution);
    try {
      return await execution;
    } finally {
      this.manual.delete(execution);
    }
  }
}

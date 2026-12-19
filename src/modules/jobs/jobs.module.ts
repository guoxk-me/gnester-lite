import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ScheduledJobEntity } from './scheduled-job.entity.js';
import { ScheduledJobRunEntity } from './scheduled-job-run.entity.js';
import { JobsService } from './jobs.service.js';
import { AuditDataModule } from '../audit/audit-data.module.js';
import { JobsAdminService } from '../identity/jobs-admin.service.js';
import { JobsController } from './jobs.controller.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([ScheduledJobEntity, ScheduledJobRunEntity]),
    AuditDataModule,
  ],
  controllers: [JobsController],
  providers: [JobsService, JobsAdminService],
})
export class JobsModule {}

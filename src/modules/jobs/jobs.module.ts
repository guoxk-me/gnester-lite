import { Module } from '@nestjs/common';
import { BackgroundTasksService } from './background-tasks.service.js';
import { JobsService } from './jobs.service.js';
@Module({
  providers: [JobsService, BackgroundTasksService],
  exports: [JobsService, BackgroundTasksService],
})
export class JobsModule {}

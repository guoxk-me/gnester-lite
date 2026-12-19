import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { IdentityModule } from '../identity/identity.module.js';
import { FilesDataModule } from '../files/files-data.module.js';
import { ResourceExportWorker } from '../identity/resource-export.worker.js';
import { BackgroundTasksController } from './background-tasks.controller.js';
import { BackgroundTaskEntity } from './background-task.entity.js';
import { BackgroundTasksService } from './background-tasks.service.js';

// AI modified: the export queue and its worker can run without the job scheduler or inbox.
@Module({
  imports: [
    TypeOrmModule.forFeature([BackgroundTaskEntity]),
    IdentityModule,
    FilesDataModule,
  ],
  controllers: [BackgroundTasksController],
  providers: [BackgroundTasksService, ResourceExportWorker],
})
export class TasksModule {}

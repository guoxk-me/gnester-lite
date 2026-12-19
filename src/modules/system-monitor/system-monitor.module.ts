import { Module } from '@nestjs/common';
import { FilesModule } from '../files/files.module.js';
import { FilesDataModule } from '../files/files-data.module.js';
import { AuditDataModule } from '../audit/audit-data.module.js';
import { AccessModule } from '../access/access.module.js';
import { SessionsDataModule } from '../sessions/sessions-data.module.js';
import { UsersDataModule } from '../users/users-data.module.js';
import { DepartmentsDataModule } from '../departments/departments-data.module.js';
import { SystemMonitorService } from '../identity/system-monitor.service.js';
import { SystemMonitorController } from './system-monitor.controller.js';

@Module({
  imports: [
    FilesModule,
    FilesDataModule,
    AuditDataModule,
    AccessModule,
    SessionsDataModule,
    UsersDataModule,
    DepartmentsDataModule,
  ],
  controllers: [SystemMonitorController],
  providers: [SystemMonitorService],
})
export class SystemMonitorModule {}

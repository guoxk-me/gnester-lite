import { Module } from '@nestjs/common';
import { SettingsDataModule } from './settings-data.module.js';
import { FilesModule } from '../files/files.module.js';
import { AuditDataModule } from '../audit/audit-data.module.js';
import { SettingsAdminService } from '../identity/settings-admin.service.js';
import { SettingsController } from './settings.controller.js';

@Module({
  imports: [SettingsDataModule, FilesModule, AuditDataModule],
  controllers: [SettingsController],
  providers: [SettingsAdminService],
})
export class SettingsModule {}

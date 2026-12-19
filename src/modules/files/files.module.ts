import { Module } from '@nestjs/common';
import { FileManagementController } from './file-management.controller.js';
import { FilesDataModule } from './files-data.module.js';
import { SettingsDataModule } from '../settings/settings-data.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { AuditDataModule } from '../audit/audit-data.module.js';
import { FilesAdminService } from '../identity/files-admin.service.js';
import {
  ConfiguredFileUploadInterceptor,
  FilesController,
} from './files.controller.js';

@Module({
  imports: [
    FilesDataModule,
    SettingsDataModule,
    IdentityModule,
    AuditDataModule,
  ],
  controllers: [FilesController],
  providers: [FilesAdminService, ConfiguredFileUploadInterceptor],
  exports: [FilesAdminService],
})
export class FilesModule {}

@Module({ imports: [FilesModule], controllers: [FileManagementController] })
export class FileManagementModule {}

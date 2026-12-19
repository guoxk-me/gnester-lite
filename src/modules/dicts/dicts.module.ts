import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditDataModule } from '../audit/audit-data.module.js';
import { DictsAdminService } from '../identity/dicts-admin.service.js';
import { DictsImportService } from '../identity/dicts-import.service.js';
import { DictsImportController } from './dicts-import.controller.js';
import { DictsController } from './dicts.controller.js';
import { DictTypeEntity } from './dict-type.entity.js';
import { DictItemEntity } from './dict-item.entity.js';
import { DictsService } from './dicts.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([DictTypeEntity, DictItemEntity]),
    AuditDataModule,
  ],
  controllers: [DictsController],
  providers: [DictsService, DictsAdminService],
  exports: [DictsService],
})
export class DictsModule {}

// AI modified: register batch imports separately so CRUD stays available without import routes.
@Module({
  imports: [DictsModule, AuditDataModule],
  controllers: [DictsImportController],
  providers: [DictsImportService],
})
export class DictsImportModule {}

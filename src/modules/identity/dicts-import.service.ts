import { Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppError } from '../../common/app-error.js';
import { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedPrincipal } from './identity.types.js';
import { importRows, importText, importEnabled } from './batch-import.js';
import { DictsService } from '../dicts/dicts.service.js';

@Injectable()
export class DictsImportService {
  constructor(
    @Inject(DictsService) private readonly dicts: DictsService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(DataSource) private readonly dataSource: DataSource,
  ) {}

  async importDictItems(
    typeId: string,
    body: unknown,
    actor: AuthenticatedPrincipal,
  ) {
    // AI modified: valid rows and their audit summary commit together; row conflicts use savepoints.
    return this.dataSource.transaction(async (manager) => {
      const report = await importRows(body, 'value', async (row) => {
        const sortOrder = row.sortOrder ?? 0;
        if (
          typeof sortOrder !== 'number' ||
          !Number.isInteger(sortOrder) ||
          Math.abs(sortOrder) > 9999
        )
          throw AppError.validation('排序须在 -9999 到 9999 之间', {
            sortOrder: '排序无效',
          });
        await manager.transaction((rowManager) =>
          this.dicts.createItem(
            {
              dictTypeId: typeId,
              value: importText(row, 'value', 64),
              label: importText(row, 'label', 64),
              description: importText(row, 'remark', 255, false),
              sortOrder,
              color: 'default',
              enabled: importEnabled(row),
            },
            rowManager,
          ),
        );
      });
      await this.audit.record(
        {
          actorUserId: actor.user.id,
          actorUsername: actor.user.username,
          action: 'dicts.batch_import',
          status: 'success',
          targetType: 'dict_type',
          targetId: typeId,
          detail: { created: report.created, failed: report.failed },
        },
        manager,
      );
      return report;
    });
  }
}

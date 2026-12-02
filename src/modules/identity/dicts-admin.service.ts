import { ERROR_CODES } from '../../common/error-codes.js';
import { importRows, importText, importEnabled } from './batch-import.js';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppError } from '../../common/app-error.js';
import { AuditService } from '../audit/audit.service.js';
import { DictsService } from '../dicts/dicts.service.js';
import type {
  CreateDictItemInput,
  CreateDictTypeInput,
  DictItemListQuery,
  DictItemListResult,
  DictItemRecord,
  DictOptionItem,
  DictTypeListQuery,
  DictTypeListResult,
  DictTypeRecord,
  UpdateDictItemInput,
  UpdateDictTypeInput,
} from '../dicts/dicts.types.js';
import type { AuthenticatedPrincipal } from './identity.types.js';

@Injectable()
export class DictsAdminService {
  constructor(
    @Inject(DictsService) private readonly dicts: DictsService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(DataSource) private readonly dataSource: DataSource,
  ) {}

  async listDictOptionsByCode(
    code: string,
  ): Promise<readonly DictOptionItem[]> {
    return this.dicts.listEnabledOptionsByCode(code);
  }

  async listDictTypes(query: DictTypeListQuery): Promise<DictTypeListResult> {
    return this.dicts.listTypes(query);
  }

  async createDictType(
    input: CreateDictTypeInput,
    actor: AuthenticatedPrincipal,
  ): Promise<DictTypeRecord> {
    const created = await this.dicts.createType(input);
    await this.audit.recordBestEffort({
      actorUserId: actor.user.id,
      actorUsername: actor.user.username,
      actorDisplayName: actor.user.displayName,
      action: 'admin.dict_type_created',
      targetType: 'dict_type',
      targetId: created.id,
      targetLabel: `${created.name} (${created.code})`,
      status: 'success',
      ipAddress: actor.session.ipAddress,
      userAgent: actor.session.userAgent,
      detail: { code: created.code, enabled: created.enabled },
    });
    return created;
  }

  async updateDictType(
    id: string,
    input: UpdateDictTypeInput,
    actor: AuthenticatedPrincipal,
  ): Promise<DictTypeRecord> {
    const updated = await this.dicts.updateType(id, input);
    await this.audit.recordBestEffort({
      actorUserId: actor.user.id,
      actorUsername: actor.user.username,
      actorDisplayName: actor.user.displayName,
      action: 'admin.dict_type_updated',
      targetType: 'dict_type',
      targetId: updated.id,
      targetLabel: `${updated.name} (${updated.code})`,
      status: 'success',
      ipAddress: actor.session.ipAddress,
      userAgent: actor.session.userAgent,
      detail: { enabled: updated.enabled },
    });
    return updated;
  }

  async deleteDictType(
    id: string,
    actor: AuthenticatedPrincipal,
  ): Promise<void> {
    const deleted = await this.dicts.deleteType(id);
    await this.audit.recordBestEffort({
      actorUserId: actor.user.id,
      actorUsername: actor.user.username,
      actorDisplayName: actor.user.displayName,
      action: 'admin.dict_type_deleted',
      targetType: 'dict_type',
      targetId: deleted.id,
      targetLabel: `${deleted.name} (${deleted.code})`,
      status: 'success',
      ipAddress: actor.session.ipAddress,
      userAgent: actor.session.userAgent,
    });
  }

  async listDictItems(query: DictItemListQuery): Promise<DictItemListResult> {
    return this.dicts.listItems(query);
  }

  async createDictItem(
    input: CreateDictItemInput,
    actor: AuthenticatedPrincipal,
  ): Promise<DictItemRecord> {
    const created = await this.dicts.createItem(input);
    await this.audit.recordBestEffort({
      actorUserId: actor.user.id,
      actorUsername: actor.user.username,
      actorDisplayName: actor.user.displayName,
      action: 'admin.dict_item_created',
      targetType: 'dict_item',
      targetId: created.id,
      targetLabel: `${created.label} (${created.value})`,
      status: 'success',
      ipAddress: actor.session.ipAddress,
      userAgent: actor.session.userAgent,
      detail: {
        dictTypeId: created.dictTypeId,
        sortOrder: created.sortOrder,
        color: created.color,
        enabled: created.enabled,
      },
    });
    return created;
  }

  async updateDictItem(
    dictTypeId: string,
    itemId: string,
    input: UpdateDictItemInput,
    actor: AuthenticatedPrincipal,
  ): Promise<DictItemRecord> {
    const updated = await this.dicts.updateItem(dictTypeId, itemId, input);
    await this.audit.recordBestEffort({
      actorUserId: actor.user.id,
      actorUsername: actor.user.username,
      actorDisplayName: actor.user.displayName,
      action: 'admin.dict_item_updated',
      targetType: 'dict_item',
      targetId: updated.id,
      targetLabel: `${updated.label} (${updated.value})`,
      status: 'success',
      ipAddress: actor.session.ipAddress,
      userAgent: actor.session.userAgent,
      detail: {
        dictTypeId: updated.dictTypeId,
        sortOrder: updated.sortOrder,
        color: updated.color,
        enabled: updated.enabled,
      },
    });
    return updated;
  }

  async deleteDictItem(
    dictTypeId: string,
    itemId: string,
    actor: AuthenticatedPrincipal,
  ): Promise<void> {
    const deleted = await this.dicts.deleteItem(dictTypeId, itemId);
    await this.audit.recordBestEffort({
      actorUserId: actor.user.id,
      actorUsername: actor.user.username,
      actorDisplayName: actor.user.displayName,
      action: 'admin.dict_item_deleted',
      targetType: 'dict_item',
      targetId: deleted.id,
      targetLabel: `${deleted.label} (${deleted.value})`,
      status: 'success',
      ipAddress: actor.session.ipAddress,
      userAgent: actor.session.userAgent,
      detail: { dictTypeId: deleted.dictTypeId },
    });
  }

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
          throw new AppError({
            status: 400,
            code: ERROR_CODES.VALIDATION_FAILED,
            message: '排序须在 -9999 到 9999 之间',
            fieldErrors: { sortOrder: '排序无效' },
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

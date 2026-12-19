import { Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import { DictsService } from '../dicts/dicts.service.js';
import type {
  CreateDictItemInput,
  CreateDictTypeInput,
  DictItemRecord,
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
    // AI modified: hold the update lock through the response snapshot and its audit entry.
    return this.dataSource.transaction(async (manager) => {
      const updated = await this.dicts.updateItem(
        dictTypeId,
        itemId,
        input,
        manager,
      );
      await this.audit.record(
        {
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
        },
        manager,
      );
      return updated;
    });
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
}

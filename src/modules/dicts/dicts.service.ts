import { Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, type EntityManager, type Repository } from 'typeorm';
import { AppError } from '../../common/app-error.js';
import { ERROR_CODES } from '../../common/error-codes.js';
import { isPostgresError } from '../../common/postgres-error.js';
import { escapeLikePattern } from '../../common/request-parsers.js';
import { DictItemEntity } from './dict-item.entity.js';
import { DictTypeEntity } from './dict-type.entity.js';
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
} from './dicts.types.js';

function toDictTypeRecord(
  entity: DictTypeEntity,
  itemCount = 0,
): DictTypeRecord {
  return {
    id: entity.id,
    code: entity.code,
    name: entity.name,
    description: entity.description,
    isSystem: entity.isSystem,
    enabled: entity.enabled,
    itemCount,
    createdAt: entity.createdAt.toISOString(),
    updatedAt: entity.updatedAt.toISOString(),
  };
}

function toDictItemRecord(entity: DictItemEntity): DictItemRecord {
  return {
    id: entity.id,
    dictTypeId: entity.dictTypeId,
    label: entity.label,
    value: entity.value,
    sortOrder: entity.sortOrder,
    color: entity.color,
    enabled: entity.enabled,
    description: entity.description,
    createdAt: entity.createdAt.toISOString(),
    updatedAt: entity.updatedAt.toISOString(),
  };
}

@Injectable()
export class DictsService {
  constructor(
    @InjectRepository(DictTypeEntity)
    private readonly dictTypes: Repository<DictTypeEntity>,
    @InjectRepository(DictItemEntity)
    private readonly dictItems: Repository<DictItemEntity>,
    @Inject(DataSource) private readonly dataSource: DataSource,
  ) {}

  // AI modified: the type and its items must both see the caller's uncommitted changes.
  private typeRepo(manager?: EntityManager): Repository<DictTypeEntity> {
    return manager?.getRepository(DictTypeEntity) ?? this.dictTypes;
  }

  private itemRepo(manager?: EntityManager): Repository<DictItemEntity> {
    return manager?.getRepository(DictItemEntity) ?? this.dictItems;
  }

  async listTypes(
    query: DictTypeListQuery = {},
    manager?: EntityManager,
  ): Promise<DictTypeListResult> {
    const qb = this.typeRepo(manager).createQueryBuilder('dictType');
    if (query.enabledOnly) {
      qb.andWhere('dictType.enabled = :enabled', { enabled: true });
    }
    if (query.keyword?.trim()) {
      const pattern = `%${escapeLikePattern(query.keyword.trim().toLowerCase())}%`;
      qb.andWhere(
        "(LOWER(dictType.code) LIKE :pattern ESCAPE '\\' OR LOWER(dictType.name) LIKE :pattern ESCAPE '\\' OR LOWER(dictType.description) LIKE :pattern ESCAPE '\\')",
        { pattern },
      );
    }
    qb.orderBy('dictType.isSystem', 'DESC').addOrderBy(
      'dictType.createdAt',
      'ASC',
    );
    const types = await qb.getMany();
    if (!types.length) {
      return { records: [], total: 0 };
    }
    const countsRaw = await this.itemRepo(manager)
      .createQueryBuilder('item')
      .select('item.dictTypeId', 'dictTypeId')
      .addSelect('COUNT(*)', 'count')
      .where('item.dictTypeId IN (:...ids)', { ids: types.map((t) => t.id) })
      .groupBy('item.dictTypeId')
      .getRawMany<{ dictTypeId: string; count: string }>();
    const countMap = new Map(
      countsRaw.map((row) => [row.dictTypeId, Number(row.count)]),
    );
    const records = types.map((entity) =>
      toDictTypeRecord(entity, countMap.get(entity.id) ?? 0),
    );
    return { records, total: records.length };
  }

  async findTypeById(
    id: string,
    manager?: EntityManager,
  ): Promise<DictTypeRecord | null> {
    const entity = await this.typeRepo(manager).findOne({ where: { id } });
    if (!entity) return null;
    const itemCount = await this.itemRepo(manager).count({
      where: { dictTypeId: entity.id },
    });
    return toDictTypeRecord(entity, itemCount);
  }

  async createType(
    input: CreateDictTypeInput,
    manager?: EntityManager,
  ): Promise<DictTypeRecord> {
    const repo = this.typeRepo(manager);
    const entity = repo.create({
      code: input.code,
      name: input.name,
      description: input.description,
      isSystem: false,
      enabled: input.enabled,
    });
    try {
      const saved = await repo.save(entity);
      return toDictTypeRecord(saved, 0);
    } catch (error) {
      if (isPostgresError(error, 'uniqueViolation', 'UQ_dict_types_code')) {
        throw new AppError({
          status: 409,
          code: ERROR_CODES.DICT_TYPE_CODE_EXISTS,
          message: '字典编码已存在',
          fieldErrors: { code: '字典编码已存在' },
        });
      }
      throw error;
    }
  }

  async updateType(
    id: string,
    input: UpdateDictTypeInput,
    manager?: EntityManager,
  ): Promise<DictTypeRecord> {
    const repo = this.typeRepo(manager);
    const entity = await repo.findOne({ where: { id } });
    if (!entity) {
      throw new AppError({
        status: 404,
        code: ERROR_CODES.DICT_TYPE_NOT_FOUND,
        message: '字典类型不存在',
      });
    }
    entity.name = input.name;
    entity.description = input.description;
    entity.enabled = input.enabled;
    const saved = await repo.save(entity);
    const itemCount = await this.itemRepo(manager).count({
      where: { dictTypeId: saved.id },
    });
    return toDictTypeRecord(saved, itemCount);
  }

  async deleteType(id: string): Promise<DictTypeRecord> {
    return this.dataSource.transaction(async (manager) => {
      const repo = this.typeRepo(manager);
      const entity = await repo
        .createQueryBuilder('dictType')
        .setLock('pessimistic_write')
        .where('dictType.id = :id', { id })
        .getOne();
      if (!entity) {
        throw new AppError({
          status: 404,
          code: ERROR_CODES.DICT_TYPE_NOT_FOUND,
          message: '字典类型不存在',
        });
      }
      if (entity.isSystem) {
        throw new AppError({
          status: 403,
          code: ERROR_CODES.SYSTEM_DICT_PROTECTED,
          message: '系统内置字典不可删除',
        });
      }
      const itemCount = await this.itemRepo(manager).count({
        where: { dictTypeId: entity.id },
      });
      if (itemCount > 0) {
        throw new AppError({
          status: 409,
          code: ERROR_CODES.DICT_TYPE_IN_USE,
          message: '该字典类型下仍有字典项，请先清空字典项后再删除',
        });
      }
      await repo.delete({ id: entity.id });
      return toDictTypeRecord(entity, 0);
    });
  }

  async listItems(
    query: DictItemListQuery,
    manager?: EntityManager,
  ): Promise<DictItemListResult> {
    const typeExists = await this.typeRepo(manager).exists({
      where: { id: query.dictTypeId },
    });
    if (!typeExists) {
      throw new AppError({
        status: 404,
        code: ERROR_CODES.DICT_TYPE_NOT_FOUND,
        message: '字典类型不存在',
      });
    }
    const qb = this.itemRepo(manager)
      .createQueryBuilder('item')
      .where('item.dictTypeId = :dictTypeId', { dictTypeId: query.dictTypeId });
    if (query.enabledOnly) {
      qb.andWhere('item.enabled = :enabled', { enabled: true });
    }
    if (query.keyword?.trim()) {
      const pattern = `%${escapeLikePattern(query.keyword.trim().toLowerCase())}%`;
      qb.andWhere(
        "(LOWER(item.label) LIKE :pattern ESCAPE '\\' OR LOWER(item.value) LIKE :pattern ESCAPE '\\' OR LOWER(item.description) LIKE :pattern ESCAPE '\\')",
        { pattern },
      );
    }
    qb.orderBy('item.sortOrder', 'ASC')
      .addOrderBy('item.createdAt', 'ASC')
      .skip((query.page - 1) * query.pageSize)
      .take(query.pageSize);
    const [entities, total] = await qb.getManyAndCount();
    return {
      records: entities.map(toDictItemRecord),
      total,
    };
  }

  async createItem(
    input: CreateDictItemInput,
    manager?: EntityManager,
  ): Promise<DictItemRecord> {
    const typeExists = await this.typeRepo(manager).exists({
      where: { id: input.dictTypeId },
    });
    if (!typeExists) {
      throw new AppError({
        status: 404,
        code: ERROR_CODES.DICT_TYPE_NOT_FOUND,
        message: '字典类型不存在',
      });
    }
    const repo = this.itemRepo(manager);
    const entity = repo.create({
      dictTypeId: input.dictTypeId,
      label: input.label,
      value: input.value,
      sortOrder: input.sortOrder,
      color: input.color,
      enabled: input.enabled,
      description: input.description,
    });
    try {
      const saved = await repo.save(entity);
      return toDictItemRecord(saved);
    } catch (error) {
      if (
        isPostgresError(error, 'uniqueViolation', 'UQ_dict_items_type_value')
      ) {
        throw new AppError({
          status: 409,
          code: ERROR_CODES.DICT_ITEM_VALUE_EXISTS,
          message: '同一字典类型下键值已存在',
          fieldErrors: { value: '该键值已存在' },
        });
      }
      throw error;
    }
  }

  async updateItem(
    dictTypeId: string,
    itemId: string,
    input: UpdateDictItemInput,
    manager: EntityManager,
  ): Promise<DictItemRecord> {
    const repo = this.itemRepo(manager);
    try {
      // AI modified: update only the submitted fields so row reordering cannot overwrite another edit.
      await repo.update({ id: itemId, dictTypeId }, input);
      const saved = await repo.findOne({ where: { id: itemId, dictTypeId } });
      if (!saved) {
        throw new AppError({
          status: 404,
          code: ERROR_CODES.DICT_ITEM_NOT_FOUND,
          message: '字典项不存在',
        });
      }
      return toDictItemRecord(saved);
    } catch (error) {
      if (
        isPostgresError(error, 'uniqueViolation', 'UQ_dict_items_type_value')
      ) {
        throw new AppError({
          status: 409,
          code: ERROR_CODES.DICT_ITEM_VALUE_EXISTS,
          message: '同一字典类型下键值已存在',
          fieldErrors: { value: '该键值已存在' },
        });
      }
      throw error;
    }
  }

  async deleteItem(
    dictTypeId: string,
    itemId: string,
    manager?: EntityManager,
  ): Promise<DictItemRecord> {
    const repo = this.itemRepo(manager);
    const entity = await repo.findOne({ where: { id: itemId, dictTypeId } });
    if (!entity) {
      throw new AppError({
        status: 404,
        code: ERROR_CODES.DICT_ITEM_NOT_FOUND,
        message: '字典项不存在',
      });
    }
    await repo.delete({ id: entity.id });
    return toDictItemRecord(entity);
  }

  async listEnabledOptionsByCode(
    code: string,
    manager?: EntityManager,
  ): Promise<readonly DictOptionItem[]> {
    const dictType = await this.typeRepo(manager).findOne({
      where: { code: code.trim(), enabled: true },
    });
    if (!dictType) return [];
    const items = await this.itemRepo(manager)
      .createQueryBuilder('item')
      .where('item.dictTypeId = :dictTypeId', { dictTypeId: dictType.id })
      .andWhere('item.enabled = :enabled', { enabled: true })
      .orderBy('item.sortOrder', 'ASC')
      .addOrderBy('item.createdAt', 'ASC')
      .getMany();
    return items.map((item) => ({
      label: item.label,
      value: item.value,
      color: item.color,
      sortOrder: item.sortOrder,
      description: item.description,
    }));
  }
}

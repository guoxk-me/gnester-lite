import { ERROR_CODES } from '../../common/error-codes.js';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager, type Repository } from 'typeorm';
import { AppError } from '../../common/app-error.js';
import { DepartmentEntity } from './department.entity.js';
import type {
  CreateDepartmentInput,
  DepartmentLeaderSummary,
  DepartmentRecord,
  DepartmentReorderDirection,
  DepartmentTreeNode,
  UpdateDepartmentInput,
} from './departments.types.js';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

function toRecord(entity: DepartmentEntity): DepartmentRecord {
  return {
    id: entity.id,
    parentId: entity.parentId,
    code: entity.code,
    name: entity.name,
    leaderUserId: entity.leaderUserId ?? null,
    leaderName: entity.leaderName,
    sortOrder: entity.sortOrder,
    enabled: entity.enabled,
    description: entity.description,
    createdAt: entity.createdAt.toISOString(),
    updatedAt: entity.updatedAt.toISOString(),
  };
}

function isPgUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: string }).code === '23505'
  );
}

@Injectable()
export class DepartmentsService {
  constructor(@Inject(DataSource) private readonly dataSource: DataSource) {}

  countDepartments(manager: EntityManager): Promise<number> {
    return this.repo(manager).count();
  }

  private repo(manager?: EntityManager): Repository<DepartmentEntity> {
    return (manager ?? this.dataSource.manager).getRepository(DepartmentEntity);
  }

  async idForCode(code: string, manager?: EntityManager) {
    return (
      (
        await this.repo(manager).findOne({
          select: { id: true },
          where: { code },
        })
      )?.id ?? null
    );
  }
  async findById(
    id: string,
    manager?: EntityManager,
  ): Promise<DepartmentRecord | null> {
    if (!isUuid(id)) return null;
    const entity = await this.repo(manager).findOne({ where: { id } });
    return entity ? toRecord(entity) : null;
  }

  async findByIds(
    ids: readonly string[],
    manager?: EntityManager,
  ): Promise<Map<string, DepartmentRecord>> {
    const validIds = Array.from(new Set(ids.filter(isUuid)));
    if (!validIds.length) return new Map();
    const entities = await this.repo(manager)
      .createQueryBuilder('dept')
      .where('dept.id IN (:...ids)', { ids: validIds })
      .getMany();
    return new Map(entities.map((entity) => [entity.id, toRecord(entity)]));
  }

  async listAll(
    options: { readonly enabledOnly?: boolean } = {},
    manager?: EntityManager,
  ): Promise<readonly DepartmentRecord[]> {
    const qb = this.repo(manager)
      .createQueryBuilder('dept')
      .orderBy('dept.sort_order', 'ASC')
      .addOrderBy('dept.created_at', 'ASC');
    if (options.enabledOnly) {
      qb.where('dept.enabled = true');
    }
    const rows = await qb.getMany();
    return rows.map(toRecord);
  }

  buildTree(
    records: readonly DepartmentRecord[],
    userCountByDeptId: ReadonlyMap<string, number>,
    leaderMap: ReadonlyMap<string, DepartmentLeaderSummary> = new Map(),
  ): readonly DepartmentTreeNode[] {
    const childrenByParent = new Map<string | null, DepartmentRecord[]>();
    const idSet = new Set(records.map((r) => r.id));

    for (const record of records) {
      const parentKey =
        record.parentId && idSet.has(record.parentId) ? record.parentId : null;
      const bucket = childrenByParent.get(parentKey) ?? [];
      bucket.push(record);
      childrenByParent.set(parentKey, bucket);
    }

    const buildNodes = (
      parentId: string | null,
    ): readonly DepartmentTreeNode[] => {
      const list = childrenByParent.get(parentId) ?? [];
      return list.map((item) => {
        const children = buildNodes(item.id);
        const userCount = userCountByDeptId.get(item.id) ?? 0;
        const totalUserCount =
          userCount +
          children.reduce((sum, child) => sum + child.totalUserCount, 0);
        const leader = item.leaderUserId
          ? (leaderMap.get(item.leaderUserId) ?? null)
          : null;
        return {
          ...item,
          leader,
          userCount,
          totalUserCount,
          children,
        };
      });
    };

    return buildNodes(null);
  }

  async getSubtreeIds(
    rootIds: readonly string[],
    manager?: EntityManager,
  ): Promise<readonly string[]> {
    const validRoots = rootIds.filter(isUuid);
    if (!validRoots.length) return [];
    const all = await this.listAll({}, manager);
    const childrenMap = new Map<string | null, string[]>();
    for (const dept of all) {
      const list = childrenMap.get(dept.parentId) ?? [];
      list.push(dept.id);
      childrenMap.set(dept.parentId, list);
    }

    const visited = new Set<string>();
    const queue = [...validRoots];
    while (queue.length) {
      const current = queue.shift()!;
      if (visited.has(current)) continue;
      visited.add(current);
      const children = childrenMap.get(current) ?? [];
      for (const childId of children) {
        if (!visited.has(childId)) queue.push(childId);
      }
    }
    return [...visited];
  }

  async createDepartment(
    input: CreateDepartmentInput,
    manager?: EntityManager,
  ): Promise<DepartmentRecord> {
    if (input.parentId !== null) {
      const parent = await this.findById(input.parentId, manager);
      if (!parent) {
        throw new AppError({
          status: 400,
          code: ERROR_CODES.PARENT_DEPARTMENT_NOT_FOUND,
          message: '所选上级部门不存在',
          fieldErrors: { parentId: '所选上级部门不存在' },
        });
      }
    }

    const repository = this.repo(manager);
    const entity = repository.create({
      parentId: input.parentId,
      code: input.code.trim(),
      name: input.name.trim(),
      leaderUserId: input.leaderUserId ?? null,
      leaderName: input.leaderName.trim(),
      sortOrder: input.sortOrder,
      enabled: input.enabled,
      description: input.description.trim(),
    });
    try {
      const saved = await repository.save(entity);
      return toRecord(saved);
    } catch (error) {
      if (isPgUniqueViolation(error)) {
        throw new AppError({
          status: 409,
          code: ERROR_CODES.DEPARTMENT_CODE_EXISTS,
          message: '部门编码已存在',
          fieldErrors: { code: '部门编码已存在' },
        });
      }
      throw error;
    }
  }

  async updateDepartment(
    id: string,
    input: UpdateDepartmentInput,
    manager?: EntityManager,
  ): Promise<DepartmentRecord> {
    if (!isUuid(id)) {
      throw new AppError({
        status: 404,
        code: ERROR_CODES.DEPARTMENT_NOT_FOUND,
        message: '部门不存在',
      });
    }
    const repository = this.repo(manager);
    const entity = await repository.findOne({ where: { id } });
    if (!entity) {
      throw new AppError({
        status: 404,
        code: ERROR_CODES.DEPARTMENT_NOT_FOUND,
        message: '部门不存在',
      });
    }

    if (input.parentId !== null) {
      if (input.parentId === id) {
        throw new AppError({
          status: 400,
          code: ERROR_CODES.DEPARTMENT_CYCLE_FORBIDDEN,
          message: '不能将上级部门设置为自身',
          fieldErrors: { parentId: '不能将上级部门设置为自身' },
        });
      }
      const parent = await this.findById(input.parentId, manager);
      if (!parent) {
        throw new AppError({
          status: 400,
          code: ERROR_CODES.PARENT_DEPARTMENT_NOT_FOUND,
          message: '所选上级部门不存在',
          fieldErrors: { parentId: '所选上级部门不存在' },
        });
      }
      const subtreeIds = await this.getSubtreeIds([id], manager);
      if (subtreeIds.includes(input.parentId)) {
        throw new AppError({
          status: 400,
          code: ERROR_CODES.DEPARTMENT_CYCLE_FORBIDDEN,
          message: '不能将上级部门设置为当前部门的子部门',
          fieldErrors: { parentId: '不能将上级部门设置为当前部门的子部门' },
        });
      }
    }

    // AI modified: a move writes only parentId, preserving simultaneous edits to department details.
    await repository.update(id, {
      parentId: input.parentId,
      name: input.name?.trim(),
      leaderUserId: input.leaderUserId,
      leaderName: input.leaderName?.trim(),
      sortOrder: input.sortOrder,
      enabled: input.enabled,
      description: input.description?.trim(),
    });
    return toRecord(await repository.findOneByOrFail({ id }));
  }

  async reorderDepartment(
    id: string,
    direction: DepartmentReorderDirection,
    manager?: EntityManager,
    allowedIds?: readonly string[],
  ): Promise<DepartmentRecord> {
    if (!isUuid(id)) {
      throw new AppError({
        status: 404,
        code: ERROR_CODES.DEPARTMENT_NOT_FOUND,
        message: '部门不存在',
      });
    }
    const repository = this.repo(manager);
    const target = await repository.findOne({ where: { id } });
    if (!target) {
      throw new AppError({
        status: 404,
        code: ERROR_CODES.DEPARTMENT_NOT_FOUND,
        message: '部门不存在',
      });
    }

    const qb = repository
      .createQueryBuilder('dept')
      .orderBy('dept.sort_order', 'ASC')
      .addOrderBy('dept.created_at', 'ASC');
    if (target.parentId === null) {
      qb.where('dept.parent_id IS NULL');
    } else {
      qb.where('dept.parent_id = :parentId', { parentId: target.parentId });
    }
    const siblings = await qb.getMany();
    if (allowedIds && siblings.some((dept) => !allowedIds.includes(dept.id)))
      throw new AppError({
        status: 403,
        code: ERROR_CODES.DATA_SCOPE_DENIED,
        message: '排序涉及范围外的同级部门',
      });
    const index = siblings.findIndex((item) => item.id === id);
    if (index === -1) return toRecord(target);

    const swapIndex = direction === 'up' ? index - 1 : index + 1;
    if (swapIndex < 0 || swapIndex >= siblings.length) {
      return toRecord(target);
    }

    const reordered = [...siblings];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(swapIndex, 0, moved);

    for (let i = 0; i < reordered.length; i += 1) {
      reordered[i].sortOrder = (i + 1) * 10;
    }
    await repository.save(reordered);
    return toRecord(moved);
  }

  async countChildren(
    parentId: string,
    manager?: EntityManager,
  ): Promise<number> {
    if (!isUuid(parentId)) return 0;
    return this.repo(manager).count({ where: { parentId } });
  }

  async deleteDepartment(
    id: string,
    manager?: EntityManager,
  ): Promise<DepartmentRecord> {
    if (!isUuid(id)) {
      throw new AppError({
        status: 404,
        code: ERROR_CODES.DEPARTMENT_NOT_FOUND,
        message: '部门不存在',
      });
    }
    const repository = this.repo(manager);
    const entity = await repository.findOne({ where: { id } });
    if (!entity) {
      throw new AppError({
        status: 404,
        code: ERROR_CODES.DEPARTMENT_NOT_FOUND,
        message: '部门不存在',
      });
    }
    const childCount = await this.countChildren(id, manager);
    if (childCount > 0) {
      throw new AppError({
        status: 409,
        code: ERROR_CODES.DEPARTMENT_HAS_CHILDREN,
        message: '该部门下仍有子部门，请先移除子部门后再删除',
      });
    }
    await repository.delete({ id });
    return toRecord(entity);
  }
}

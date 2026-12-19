import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';
import { AppError } from '../../common/app-error.js';
import { ERROR_CODES } from '../../common/error-codes.js';
import { isPostgresError } from '../../common/postgres-error.js';
import { escapeLikePattern } from '../../common/request-parsers.js';
import { createAppAbility, isSuperAdminGrant } from './ability.factory.js';
import { RoleEntity } from './role.entity.js';
import {
  ALLOWED_CUSTOM_PERMISSION_KEYS,
  PERMISSION_CATALOG,
  SUPER_ADMIN_ROLE_CODE,
  type AppAbility,
  type AppAction,
  type AppSubject,
  type CreateRoleInput,
  type PermissionCatalogItem,
  type PermissionGrant,
  type RoleListQuery,
  type RoleListResult,
  type RoleRecord,
  type UpdateRoleInput,
} from './access.types.js';

// AI modified: expose an existing manage grant as the four editable permissions after a CRUD split.
// Never accept a new manage grant or promote a partial assignment.
const crudActions = ['read', 'create', 'update', 'delete'] as const;
function expandLegacyGrants(
  permissions: readonly PermissionGrant[],
  stored: readonly PermissionGrant[] = permissions,
): readonly PermissionGrant[] {
  const legacySubjects = new Set(
    stored
      .filter(
        ({ action, subject }) =>
          action === 'manage' &&
          !ALLOWED_CUSTOM_PERMISSION_KEYS.has(`manage:${subject}`) &&
          crudActions.every((key) =>
            ALLOWED_CUSTOM_PERMISSION_KEYS.has(`${key}:${subject}`),
          ),
      )
      .map(({ subject }) => subject),
  );
  if (!legacySubjects.size) return permissions;
  const grants = new Map<string, PermissionGrant>();
  for (const { action, subject } of permissions) {
    const actions =
      action === 'manage' && legacySubjects.has(subject)
        ? crudActions
        : [action];
    for (const key of actions)
      grants.set(`${key}:${subject}`, { action: key, subject });
  }
  return [...grants.values()];
}

function toRoleRecord(entity: RoleEntity): RoleRecord {
  return {
    id: entity.id,
    code: entity.code,
    name: entity.name,
    dataScope: entity.dataScope,
    customDeptIds: entity.customDeptIds,
    description: entity.description,
    isSystem: entity.isSystem,
    permissions: expandLegacyGrants(entity.permissions),
    createdAt: entity.createdAt.toISOString(),
    updatedAt: entity.updatedAt.toISOString(),
  };
}

@Injectable()
export class AccessService {
  constructor(
    @InjectRepository(RoleEntity)
    private readonly roles: Repository<RoleEntity>,
  ) {}

  countRoles(manager: EntityManager): Promise<number> {
    return manager.count(RoleEntity);
  }

  private repo(manager?: EntityManager): Repository<RoleEntity> {
    return manager?.getRepository(RoleEntity) ?? this.roles;
  }

  getPermissionCatalog(): readonly PermissionCatalogItem[] {
    return PERMISSION_CATALOG;
  }

  validateCustomPermissions(
    permissions: readonly PermissionGrant[],
  ): PermissionGrant[] {
    const deduped = new Map<string, PermissionGrant>();
    for (const perm of permissions) {
      const key = `${perm.action}:${perm.subject}`;
      if (!ALLOWED_CUSTOM_PERMISSION_KEYS.has(key)) {
        throw new AppError({
          status: 400,
          code: ERROR_CODES.INVALID_PERMISSION,
          message: `不允许授予权限：${key}`,
          fieldErrors: { permissions: `不允许授予权限：${key}` },
        });
      }
      deduped.set(key, { action: perm.action, subject: perm.subject });
    }
    return [...deduped.values()];
  }

  createAbilityForRole(role: RoleRecord): AppAbility {
    return createAppAbility({
      isSuperAdmin: isSuperAdminGrant(role),
      permissions: role.permissions,
    });
  }

  hasPermission(role: RoleRecord, action: string, subject: string): boolean {
    const ability = this.createAbilityForRole(role);
    return ability.can(action as AppAction, subject as AppSubject);
  }

  isSuperAdminRole(role: RoleRecord): boolean {
    return isSuperAdminGrant(role);
  }

  async ensureSuperAdminRole(manager?: EntityManager): Promise<RoleRecord> {
    const repository = this.repo(manager);
    const existing = await repository.findOne({
      where: { code: SUPER_ADMIN_ROLE_CODE },
    });
    if (existing) return toRoleRecord(existing);

    await repository
      .createQueryBuilder()
      .insert()
      .into(RoleEntity)
      .values({
        code: SUPER_ADMIN_ROLE_CODE,
        name: '超级管理员',
        description: '内置超级管理员角色，拥有全部系统权限且受保护',
        isSystem: true,
        permissions: [],
      })
      .orIgnore()
      .execute();

    const loaded = await repository.findOneOrFail({
      where: { code: SUPER_ADMIN_ROLE_CODE },
    });
    return toRoleRecord(loaded);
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
  ): Promise<RoleRecord | null> {
    const entity = await this.repo(manager).findOne({ where: { id } });
    return entity ? toRoleRecord(entity) : null;
  }

  async findByIdForUpdate(
    id: string,
    manager: EntityManager,
  ): Promise<RoleRecord | null> {
    const entity = await this.repo(manager)
      .createQueryBuilder('role')
      .setLock('pessimistic_write')
      .where('role.id = :id', { id })
      .getOne();
    return entity ? toRoleRecord(entity) : null;
  }

  async findByIds(
    ids: readonly string[],
    manager?: EntityManager,
  ): Promise<Map<string, RoleRecord>> {
    if (!ids.length) return new Map();
    const entities = await this.repo(manager)
      .createQueryBuilder('role')
      .where('role.id IN (:...ids)', { ids: [...new Set(ids)] })
      .getMany();
    return new Map(entities.map((e) => [e.id, toRoleRecord(e)]));
  }

  listRoleLabels() {
    return this.roles.find({
      select: { id: true, code: true, name: true },
      order: { code: 'ASC' },
    });
  }

  async listRoles(
    query: RoleListQuery,
    manager?: EntityManager,
  ): Promise<RoleListResult> {
    const qb = this.repo(manager).createQueryBuilder('role');
    const keyword = query.keyword?.trim();
    if (keyword) {
      qb.andWhere(
        "(role.name ILIKE :kw ESCAPE '\\' OR role.code ILIKE :kw ESCAPE '\\' OR role.description ILIKE :kw ESCAPE '\\')",
        { kw: `%${escapeLikePattern(keyword)}%` },
      );
    }
    qb.orderBy('role.isSystem', 'DESC')
      .addOrderBy('role.createdAt', 'ASC')
      .addOrderBy('role.id', 'ASC')
      .skip((query.page - 1) * query.pageSize)
      .take(query.pageSize);

    const [entities, total] = await qb.getManyAndCount();
    return {
      records: entities.map(toRoleRecord),
      total,
    };
  }

  async createRole(
    input: CreateRoleInput,
    manager?: EntityManager,
  ): Promise<RoleRecord> {
    const repository = this.repo(manager);
    const code = input.code.trim();
    const name = input.name.trim();
    if (code === SUPER_ADMIN_ROLE_CODE) {
      throw new AppError({
        status: 400,
        code: ERROR_CODES.RESERVED_ROLE_CODE,
        message: '角色编码为系统保留值',
        fieldErrors: { code: '角色编码为系统保留值' },
      });
    }
    const permissions = this.validateCustomPermissions(input.permissions);
    const entity = repository.create({
      code,
      name,
      description: input.description.trim(),
      dataScope: input.dataScope ?? 'all',
      customDeptIds: [...(input.customDeptIds ?? [])],
      isSystem: false,
      permissions,
    });
    return this.saveRole(repository, entity);
  }

  async updateRole(
    id: string,
    input: UpdateRoleInput,
    manager: EntityManager,
  ): Promise<RoleRecord> {
    const repository = this.repo(manager);
    // AI modified: read grants under the transaction lock so omitted fields survive concurrent edits.
    const entity = await repository.findOne({
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
    if (!entity) {
      throw new AppError({
        status: 404,
        code: ERROR_CODES.ROLE_NOT_FOUND,
        message: '角色不存在',
      });
    }
    if (entity.isSystem) {
      throw new AppError({
        status: 403,
        code: ERROR_CODES.SYSTEM_ROLE_PROTECTED,
        message: '内置超级管理员角色受保护，不可修改权限',
      });
    }
    entity.name = input.name.trim();
    if (input.permissions !== undefined)
      entity.permissions = this.validateCustomPermissions(
        expandLegacyGrants(input.permissions, entity.permissions),
      );
    if (input.description !== undefined)
      entity.description = input.description.trim();
    if (input.dataScope !== undefined) {
      entity.dataScope = input.dataScope;
      entity.customDeptIds = [...(input.customDeptIds ?? [])];
    }
    return this.saveRole(repository, entity);
  }

  // AI modified: let the database arbitrate competing writes and keep unrelated failures visible.
  private async saveRole(
    repository: Repository<RoleEntity>,
    role: RoleEntity,
  ): Promise<RoleRecord> {
    try {
      return toRoleRecord(await repository.save(role));
    } catch (error) {
      const isCodeConflict = isPostgresError(
        error,
        'uniqueViolation',
        'UQ_roles_code',
      );
      if (
        !isCodeConflict &&
        !isPostgresError(error, 'uniqueViolation', 'UQ_roles_name')
      )
        throw error;
      const message = isCodeConflict ? '角色编码已存在' : '角色名称已存在';
      throw new AppError({
        status: 409,
        code: ERROR_CODES.ROLE_CONFLICT,
        message,
        fieldErrors: { [isCodeConflict ? 'code' : 'name']: message },
      });
    }
  }

  async deleteRole(id: string, manager: EntityManager): Promise<void> {
    const repository = this.repo(manager);
    const entity = await repository.findOne({ where: { id } });
    if (!entity) {
      throw new AppError({
        status: 404,
        code: ERROR_CODES.ROLE_NOT_FOUND,
        message: '角色不存在',
      });
    }
    if (entity.isSystem) {
      throw new AppError({
        status: 403,
        code: ERROR_CODES.SYSTEM_ROLE_PROTECTED,
        message: '内置超级管理员角色不可删除',
      });
    }
    await repository.delete({ id });
  }
}

import { ERROR_CODES } from '../../common/error-codes.js';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager, type Repository } from 'typeorm';
import { AppError } from '../../common/app-error.js';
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

function toRoleRecord(entity: RoleEntity): RoleRecord {
  return {
    id: entity.id,
    code: entity.code,
    name: entity.name,
    dataScope: entity.dataScope,
    customDeptIds: entity.customDeptIds,
    description: entity.description,
    isSystem: entity.isSystem,
    permissions: entity.permissions,
    createdAt: entity.createdAt.toISOString(),
    updatedAt: entity.updatedAt.toISOString(),
  };
}

@Injectable()
export class AccessService {
  constructor(@Inject(DataSource) private readonly dataSource: DataSource) {}

  countRoles(manager: EntityManager): Promise<number> {
    return this.repo(manager).count();
  }

  private repo(manager?: EntityManager): Repository<RoleEntity> {
    return (manager ?? this.dataSource.manager).getRepository(RoleEntity);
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

  roleDistribution() {
    return this.dataSource.query<
      { roleCode: string; roleName: string; count: number }[]
    >(
      'SELECT r.code AS "roleCode", r.name AS "roleName",count(u.id)::int AS count FROM roles r LEFT JOIN users u ON u.role_id=r.id GROUP BY r.id ORDER BY count DESC,r.code',
    );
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
    const conflict = await repository
      .createQueryBuilder('role')
      .where('role.code = :code OR role.name = :name', { code, name })
      .getOne();
    if (conflict) {
      const field = conflict.code === code ? 'code' : 'name';
      throw new AppError({
        status: 409,
        code: ERROR_CODES.ROLE_CONFLICT,
        message: field === 'code' ? '角色编码已存在' : '角色名称已存在',
        fieldErrors: {
          [field]: field === 'code' ? '角色编码已存在' : '角色名称已存在',
        },
      });
    }
    const entity = repository.create({
      code,
      name,
      description: input.description.trim(),
      dataScope: input.dataScope ?? 'all',
      customDeptIds: [...(input.customDeptIds ?? [])],
      isSystem: false,
      permissions,
    });
    const saved = await repository.save(entity);
    return toRoleRecord(saved);
  }

  async updateRole(
    id: string,
    input: UpdateRoleInput,
    manager?: EntityManager,
  ): Promise<RoleRecord> {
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
        message: '内置超级管理员角色受保护，不可修改权限',
      });
    }
    const name = input.name.trim();
    const permissions = this.validateCustomPermissions(input.permissions);
    const duplicate = await repository
      .createQueryBuilder('role')
      .where('role.name = :name AND role.id != :id', { name, id })
      .getOne();
    if (duplicate) {
      throw new AppError({
        status: 409,
        code: ERROR_CODES.ROLE_CONFLICT,
        message: '角色名称已存在',
        fieldErrors: { name: '角色名称已存在' },
      });
    }
    entity.name = name;
    entity.description = input.description.trim();
    if (input.dataScope !== undefined) {
      entity.dataScope = input.dataScope;
      entity.customDeptIds = [...(input.customDeptIds ?? [])];
    }
    entity.permissions = permissions;
    const saved = await repository.save(entity);
    return toRoleRecord(saved);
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

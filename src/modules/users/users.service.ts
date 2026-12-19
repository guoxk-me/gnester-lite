import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';
import { AppError } from '../../common/app-error.js';
import { ERROR_CODES } from '../../common/error-codes.js';
import { isPostgresError } from '../../common/postgres-error.js';
import { escapeLikePattern, isUuid } from '../../common/request-parsers.js';
import { UserEntity } from './user.entity.js';
import type {
  CreateUserInput,
  UpdatePasswordInput,
  UpdateSelfProfileInput,
  UpdateUserInput,
  UserAuthRecord,
  UserListQuery,
  UserListResult,
  UserRecord,
} from './users.types.js';

function toUserRecord(entity: UserEntity): UserRecord {
  return {
    id: entity.id,
    username: entity.username,
    displayName: entity.displayName,
    email: entity.email,
    avatarUrl: entity.avatarUrl ?? null,
    roleId: entity.roleId,
    departmentId: entity.departmentId ?? null,
    enabled: entity.enabled,
    mustChangePassword: entity.mustChangePassword,
    tempPasswordExpiresAt: entity.tempPasswordExpiresAt
      ? entity.tempPasswordExpiresAt.toISOString()
      : null,
    createdAt: entity.createdAt.toISOString(),
    updatedAt: entity.updatedAt.toISOString(),
  };
}

function toUserAuthRecord(entity: UserEntity): UserAuthRecord {
  return {
    ...toUserRecord(entity),
    passwordHash: entity.passwordHash,
  };
}

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(UserEntity)
    private readonly users: Repository<UserEntity>,
  ) {}

  countUsers(manager: EntityManager): Promise<number> {
    return manager.count(UserEntity);
  }

  private repo(manager?: EntityManager): Repository<UserEntity> {
    return manager?.getRepository(UserEntity) ?? this.users;
  }

  async findById(
    id: string,
    manager?: EntityManager,
  ): Promise<UserRecord | null> {
    if (!isUuid(id)) return null;
    const entity = await this.repo(manager).findOne({ where: { id } });
    return entity ? toUserRecord(entity) : null;
  }

  async findByIds(
    ids: readonly string[],
    manager?: EntityManager,
  ): Promise<Map<string, UserRecord>> {
    const validIds = Array.from(new Set(ids.filter(isUuid)));
    if (!validIds.length) return new Map();
    const entities = await this.repo(manager)
      .createQueryBuilder('user')
      .where('user.id IN (:...ids)', { ids: validIds })
      .getMany();
    return new Map(entities.map((entity) => [entity.id, toUserRecord(entity)]));
  }

  async findAuthById(
    id: string,
    manager?: EntityManager,
  ): Promise<UserAuthRecord | null> {
    const entity = await this.repo(manager).findOne({ where: { id } });
    return entity ? toUserAuthRecord(entity) : null;
  }

  async findByIdForUpdate(
    id: string,
    manager: EntityManager,
  ): Promise<UserAuthRecord | null> {
    const entity = await this.repo(manager)
      .createQueryBuilder('user')
      .setLock('pessimistic_write')
      .where('user.id = :id', { id })
      .getOne();
    return entity ? toUserAuthRecord(entity) : null;
  }

  async findAuthByUsername(
    username: string,
    manager?: EntityManager,
    forUpdate = false,
  ): Promise<UserAuthRecord | null> {
    const account = this.repo(manager)
      .createQueryBuilder('user')
      .where('LOWER(user.username) = LOWER(:username)', {
        username: username.trim(),
      });
    if (forUpdate) account.setLock('pessimistic_write');
    const entity = await account.getOne();
    return entity ? toUserAuthRecord(entity) : null;
  }

  async countByRoleId(
    roleId: string,
    manager?: EntityManager,
  ): Promise<number> {
    return this.repo(manager).count({ where: { roleId } });
  }

  async countEnabledByRoleId(
    roleId: string,
    manager?: EntityManager,
  ): Promise<number> {
    return this.repo(manager).count({ where: { roleId, enabled: true } });
  }

  async listUsers(
    query: UserListQuery,
    manager?: EntityManager,
  ): Promise<UserListResult> {
    const qb = this.repo(manager).createQueryBuilder('user');
    const keyword = query.keyword?.trim();
    if (keyword) {
      qb.andWhere(
        "(user.username ILIKE :kw ESCAPE '\\' OR user.displayName ILIKE :kw ESCAPE '\\' OR user.email ILIKE :kw ESCAPE '\\')",
        { kw: `%${escapeLikePattern(keyword)}%` },
      );
    }
    if (query.userIds)
      qb.andWhere('user.id=ANY(:userIds)', { userIds: query.userIds });
    if (query.enabledOnly) {
      qb.andWhere('user.enabled = true');
    }
    if (query.roleId) {
      qb.andWhere('user.roleId = :roleId', { roleId: query.roleId });
    }
    if (query.unassignedOnly) {
      qb.andWhere('user.department_id IS NULL');
    } else if (query.departmentIds) {
      if (!query.departmentIds.length) {
        return { records: [], total: 0 };
      }
      qb.andWhere('user.department_id IN (:...departmentIds)', {
        departmentIds: query.departmentIds,
      });
    }
    qb.orderBy('user.createdAt', 'DESC')
      .addOrderBy('user.id', 'ASC')
      .skip((query.page - 1) * query.pageSize)
      .take(query.pageSize);

    const [entities, total] = await qb.getManyAndCount();
    return {
      records: entities.map(toUserRecord),
      total,
    };
  }

  async createUser(
    input: CreateUserInput,
    manager?: EntityManager,
  ): Promise<UserRecord> {
    const repository = this.repo(manager);
    const username = input.username.trim();
    const entity = repository.create({
      username,
      displayName: input.displayName.trim(),
      email: input.email ? input.email.trim() : null,
      roleId: input.roleId,
      departmentId: input.departmentId ?? null,
      enabled: input.enabled,
      passwordHash: input.passwordHash,
      mustChangePassword: input.mustChangePassword,
      tempPasswordExpiresAt: input.tempPasswordExpiresAt,
    });
    // AI modified: the unique indexes also cover two requests racing to register the same username.
    try {
      return toUserRecord(await repository.save(entity));
    } catch (error) {
      if (
        isPostgresError(error, 'uniqueViolation', 'UQ_users_username') ||
        isPostgresError(error, 'uniqueViolation', 'IDX_users_username_lower')
      ) {
        throw new AppError({
          status: 409,
          code: ERROR_CODES.USERNAME_CONFLICT,
          message: '用户名已存在',
          fieldErrors: { username: '用户名已存在' },
        });
      }
      throw error;
    }
  }

  async updateUser(
    id: string,
    input: UpdateUserInput,
    manager?: EntityManager,
  ): Promise<UserRecord> {
    const repository = this.repo(manager);
    const entity = await repository.findOne({ where: { id } });
    if (!entity) {
      throw new AppError({
        status: 404,
        code: ERROR_CODES.USER_NOT_FOUND,
        message: '用户不存在',
      });
    }
    entity.displayName = input.displayName.trim();
    entity.email = input.email ? input.email.trim() : null;
    entity.roleId = input.roleId;
    if (input.departmentId !== undefined) {
      entity.departmentId = input.departmentId;
    }
    entity.enabled = input.enabled;
    const saved = await repository.save(entity);
    return toUserRecord(saved);
  }

  async updatePassword(
    id: string,
    input: UpdatePasswordInput,
    manager?: EntityManager,
  ): Promise<UserRecord> {
    const repository = this.repo(manager);
    const entity = await repository.findOne({ where: { id } });
    if (!entity) {
      throw new AppError({
        status: 404,
        code: ERROR_CODES.USER_NOT_FOUND,
        message: '用户不存在',
      });
    }
    entity.passwordHash = input.passwordHash;
    entity.mustChangePassword = input.mustChangePassword;
    entity.tempPasswordExpiresAt = input.tempPasswordExpiresAt;
    const saved = await repository.save(entity);
    return toUserRecord(saved);
  }

  async updateSelfProfile(
    id: string,
    input: UpdateSelfProfileInput,
    manager?: EntityManager,
  ): Promise<UserRecord> {
    const repository = this.repo(manager);
    // AI modified: a profile edit must never restore credentials or roles read before a concurrent reset.
    await repository.update(id, {
      displayName: input.displayName.trim(),
      email: input.email?.trim() || null,
      ...(input.avatarUrl !== undefined && { avatarUrl: input.avatarUrl }),
    });
    const user = await repository.findOneBy({ id });
    if (!user) {
      throw new AppError({
        status: 404,
        code: ERROR_CODES.USER_NOT_FOUND,
        message: '用户不存在',
      });
    }
    return toUserRecord(user);
  }

  async deleteUser(id: string, manager: EntityManager): Promise<void> {
    const result = await manager.delete(UserEntity, { id });
    if (!result.affected) {
      throw new AppError({
        status: 404,
        code: ERROR_CODES.USER_NOT_FOUND,
        message: '用户不存在',
      });
    }
  }

  async countByDepartmentId(
    departmentId: string,
    manager?: EntityManager,
  ): Promise<number> {
    return this.repo(manager).count({ where: { departmentId } });
  }

  async updateUsersDepartment(
    userIds: readonly string[],
    departmentId: string | null,
    manager?: EntityManager,
  ): Promise<number> {
    const validIds = Array.from(new Set(userIds.filter(isUuid)));
    if (!validIds.length) return 0;
    const result = await this.repo(manager)
      .createQueryBuilder()
      .update(UserEntity)
      .set({ departmentId })
      .where('id IN (:...ids)', { ids: validIds })
      .execute();
    return result.affected ?? 0;
  }

  async countUsersByRole() {
    const counts = await this.users
      .createQueryBuilder('member')
      .select('member.role_id', 'roleId')
      .addSelect('COUNT(*)::int', 'count')
      .groupBy('member.role_id')
      .getRawMany<{ roleId: string; count: number }>();
    return new Map(counts.map(({ roleId, count }) => [roleId, count]));
  }

  async countByDepartmentIds(
    manager?: EntityManager,
  ): Promise<Map<string, number>> {
    const rows = await this.repo(manager)
      .createQueryBuilder('user')
      .select('user.department_id', 'departmentId')
      .addSelect('COUNT(*)::int', 'count')
      .where('user.department_id IS NOT NULL')
      .groupBy('user.department_id')
      .getRawMany<{ departmentId: string; count: number | string }>();
    const map = new Map<string, number>();
    for (const row of rows) {
      map.set(row.departmentId, Number(row.count) || 0);
    }
    return map;
  }

  async listDepartmentMemberIds(ids: readonly string[]) {
    const users = await this.users
      .createQueryBuilder('member')
      .select('member.id', 'id')
      .where('member.department_id=ANY(:ids)', { ids })
      .getRawMany<{ id: string }>();
    return users.map((user) => user.id);
  }
  async listEnabledUserIds(
    filter?: {
      readonly roleIds?: readonly string[];
      readonly departmentIds?: readonly string[];
      readonly userIds?: readonly string[];
    },
    manager?: EntityManager,
  ): Promise<readonly string[]> {
    const qb = this.repo(manager)
      .createQueryBuilder('user')
      .select('user.id', 'id')
      .where('user.enabled = true');

    if (filter?.roleIds) {
      if (!filter.roleIds.length) return [];
      qb.andWhere('user.role_id IN (:...roleIds)', { roleIds: filter.roleIds });
    }
    if (filter?.departmentIds) {
      if (!filter.departmentIds.length) return [];
      qb.andWhere('user.department_id IN (:...departmentIds)', {
        departmentIds: filter.departmentIds,
      });
    }
    if (filter?.userIds) {
      if (!filter.userIds.length) return [];
      qb.andWhere('user.id IN (:...userIds)', { userIds: filter.userIds });
    }

    const rows = await qb.getRawMany<{ id: string }>();
    return rows.map((row) => row.id);
  }
}

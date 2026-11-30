import { Inject, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager, type Repository } from 'typeorm';
import { AppError } from '../../common/app-error.js';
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
    roleId: entity.roleId,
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
  constructor(@Inject(DataSource) private readonly dataSource: DataSource) {}

  private repo(manager?: EntityManager): Repository<UserEntity> {
    return (manager ?? this.dataSource.manager).getRepository(UserEntity);
  }

  async findById(
    id: string,
    manager?: EntityManager,
  ): Promise<UserRecord | null> {
    const entity = await this.repo(manager).findOne({ where: { id } });
    return entity ? toUserRecord(entity) : null;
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
  ): Promise<UserAuthRecord | null> {
    const entity = await this.repo(manager)
      .createQueryBuilder('user')
      .where('LOWER(user.username) = LOWER(:username)', {
        username: username.trim(),
      })
      .getOne();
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
        '(user.username ILIKE :kw OR user.displayName ILIKE :kw OR user.email ILIKE :kw)',
        { kw: `%${keyword}%` },
      );
    }
    if (query.enabledOnly) {
      qb.andWhere('user.enabled = true');
    }
    if (query.roleId) {
      qb.andWhere('user.roleId = :roleId', { roleId: query.roleId });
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
    const conflict = await repository
      .createQueryBuilder('user')
      .where('LOWER(user.username) = LOWER(:username)', { username })
      .getOne();
    if (conflict) {
      throw new AppError({
        status: 409,
        code: 'USERNAME_CONFLICT',
        message: '用户名已存在',
        fieldErrors: { username: '用户名已存在' },
      });
    }
    const entity = repository.create({
      username,
      displayName: input.displayName.trim(),
      email: input.email ? input.email.trim() : null,
      roleId: input.roleId,
      enabled: input.enabled,
      passwordHash: input.passwordHash,
      mustChangePassword: input.mustChangePassword,
      tempPasswordExpiresAt: input.tempPasswordExpiresAt,
    });
    const saved = await repository.save(entity);
    return toUserRecord(saved);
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
        code: 'USER_NOT_FOUND',
        message: '用户不存在',
      });
    }
    entity.displayName = input.displayName.trim();
    entity.email = input.email ? input.email.trim() : null;
    entity.roleId = input.roleId;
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
        code: 'USER_NOT_FOUND',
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
    const entity = await repository.findOne({ where: { id } });
    if (!entity) {
      throw new AppError({
        status: 404,
        code: 'USER_NOT_FOUND',
        message: '用户不存在',
      });
    }
    entity.displayName = input.displayName.trim();
    entity.email = input.email ? input.email.trim() : null;
    const saved = await repository.save(entity);
    return toUserRecord(saved);
  }

  async deleteUser(id: string, manager: EntityManager): Promise<void> {
    const result = await this.repo(manager).delete({ id });
    if (!result.affected) {
      throw new AppError({
        status: 404,
        code: 'USER_NOT_FOUND',
        message: '用户不存在',
      });
    }
  }
}

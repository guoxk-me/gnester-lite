import { ERROR_CODES } from '../../common/error-codes.js';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppError } from '../../common/app-error.js';
import { AccessService } from '../access/access.service.js';
import type {
  CreateRoleInput,
  PermissionCatalogItem,
  RoleListQuery,
  RoleListResult,
  RoleRecord,
  UpdateRoleInput,
} from '../access/access.types.js';
import { AuditService } from '../audit/audit.service.js';
import { UsersService } from '../users/users.service.js';
import type { AuthenticatedPrincipal } from './identity.types.js';
import { DataScopeService } from './data-scope.service.js';

@Injectable()
export class RolesAdminService {
  constructor(
    @Inject(AccessService) private readonly access: AccessService,
    @Inject(DataScopeService) private readonly dataScope: DataScopeService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(DataSource) private readonly dataSource: DataSource,
    @Inject(UsersService) private readonly users: UsersService,
  ) {}

  getPermissionCatalog(): readonly PermissionCatalogItem[] {
    return this.access.getPermissionCatalog();
  }

  async listRoles(query: RoleListQuery): Promise<RoleListResult> {
    return this.access.listRoles(query);
  }

  async getRole(id: string): Promise<RoleRecord> {
    const role = await this.access.findById(id);
    if (!role) {
      throw new AppError({
        status: 404,
        code: ERROR_CODES.ROLE_NOT_FOUND,
        message: '角色不存在',
      });
    }
    return role;
  }

  async createRole(
    input: CreateRoleInput,
    actor?: AuthenticatedPrincipal,
  ): Promise<RoleRecord> {
    await this.dataScope.validateScopeDepartments(input);
    return this.dataSource.transaction(async (manager) => {
      const created = await this.access.createRole(input, manager);
      if (actor) {
        await this.audit.record(
          {
            actorUserId: actor.user.id,
            actorUsername: actor.user.username,
            actorDisplayName: actor.user.displayName,
            action: 'admin.role_created',
            targetType: 'role',
            targetId: created.id,
            targetLabel: `${created.name} (${created.code})`,
            status: 'success',
            ipAddress: actor.session.ipAddress,
            userAgent: actor.session.userAgent,
            detail: {
              code: created.code,
              permissions: created.permissions.map(
                (p) => `${p.action}:${p.subject}`,
              ),
            },
          },
          manager,
        );
      }
      return created;
    });
  }

  async updateRole(
    id: string,
    input: UpdateRoleInput,
    actor?: AuthenticatedPrincipal,
  ): Promise<RoleRecord> {
    await this.dataScope.validateScopeDepartments(input);
    return this.dataSource.transaction(async (manager) => {
      const updated = await this.access.updateRole(id, input, manager);
      if (actor) {
        await this.audit.record(
          {
            actorUserId: actor.user.id,
            actorUsername: actor.user.username,
            actorDisplayName: actor.user.displayName,
            action: 'admin.role_updated',
            targetType: 'role',
            targetId: updated.id,
            targetLabel: `${updated.name} (${updated.code})`,
            status: 'success',
            ipAddress: actor.session.ipAddress,
            userAgent: actor.session.userAgent,
            detail: {
              permissions: updated.permissions.map(
                (p) => `${p.action}:${p.subject}`,
              ),
            },
          },
          manager,
        );
      }
      return updated;
    });
  }

  async deleteRole(id: string, actor?: AuthenticatedPrincipal): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const role = await this.access.findByIdForUpdate(id, manager);
      if (!role) {
        throw new AppError({
          status: 404,
          code: ERROR_CODES.ROLE_NOT_FOUND,
          message: '角色不存在',
        });
      }
      if (role.isSystem) {
        throw new AppError({
          status: 403,
          code: ERROR_CODES.SYSTEM_ROLE_PROTECTED,
          message: '内置超级管理员角色不可删除',
        });
      }
      const assigned = await this.users.countByRoleId(id, manager);
      if (assigned > 0) {
        throw new AppError({
          status: 409,
          code: ERROR_CODES.ROLE_IN_USE,
          message: '该角色仍有关联用户，请先调整用户角色后再删除',
        });
      }
      await this.access.deleteRole(id, manager);
      if (actor) {
        await this.audit.record(
          {
            actorUserId: actor.user.id,
            actorUsername: actor.user.username,
            actorDisplayName: actor.user.displayName,
            action: 'admin.role_deleted',
            targetType: 'role',
            targetId: role.id,
            targetLabel: `${role.name} (${role.code})`,
            status: 'success',
            ipAddress: actor.session.ipAddress,
            userAgent: actor.session.userAgent,
          },
          manager,
        );
      }
    });
  }
}

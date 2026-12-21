import { createHash } from 'node:crypto';
import { completeOperation } from '../../common/complete-write.js';
import { ERROR_CODES } from '../../common/error-codes.js';
import { checkDepartment, checkOwner } from './data-scope.js';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppError } from '../../common/app-error.js';
import { AuditService } from '../audit/audit.service.js';
import { DepartmentsService } from '../departments/departments.service.js';
import type {
  CreateDepartmentInput,
  DepartmentLeaderSummary,
  DepartmentRecord,
  DepartmentReorderDirection,
  DepartmentTreeNode,
  UpdateDepartmentInput,
} from '../departments/departments.types.js';
import { UsersService } from '../users/users.service.js';
import type { UserRecord } from '../users/users.types.js';
import type { AuthenticatedPrincipal } from './identity.types.js';
import { DataScopeService } from './data-scope.service.js';

@Injectable()
export class DepartmentsAdminService {
  constructor(
    @Inject(DepartmentsService)
    private readonly departments: DepartmentsService,
    @Inject(UsersService) private readonly users: UsersService,
    @Inject(DataScopeService) private readonly dataScope: DataScopeService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(DataSource) private readonly dataSource: DataSource,
  ) {}

  private toLeaderSummary(user: UserRecord): DepartmentLeaderSummary {
    return {
      id: user.id,
      username: user.username,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl,
    };
  }

  async listDepartmentTree(
    options: { readonly enabledOnly?: boolean },
    actor: AuthenticatedPrincipal,
  ): Promise<readonly DepartmentTreeNode[]> {
    const [all, userCountByDeptId] = await Promise.all([
      this.departments.listAll(options),
      this.users.countByDepartmentIds(),
    ]);
    const scope = await this.dataScope.resolveDataScope(actor);
    const visible = scope.departmentIds
      ? all
          .filter((dept) => scope.departmentIds!.includes(dept.id))
          .map((dept) => ({
            ...dept,
            parentId:
              dept.parentId && scope.departmentIds!.includes(dept.parentId)
                ? dept.parentId
                : null,
            ...(dept.leaderUserId && !scope.userIds?.includes(dept.leaderUserId)
              ? { leaderUserId: null, leaderName: '' }
              : {}),
          }))
      : all;
    if (scope.mode === 'self') {
      userCountByDeptId.clear();
      if (actor.user.departmentId)
        userCountByDeptId.set(actor.user.departmentId, 1);
    }
    const leaderIds = visible
      .map((item) => item.leaderUserId)
      .filter((id): id is string => Boolean(id));
    const leaderUsers = await this.users.findByIds(leaderIds);
    const leaderMap = new Map<string, DepartmentLeaderSummary>();
    for (const [userId, user] of leaderUsers) {
      leaderMap.set(userId, this.toLeaderSummary(user));
    }
    return this.departments.buildTree(visible, userCountByDeptId, leaderMap);
  }

  async createDepartment(
    input: CreateDepartmentInput,
    actor: AuthenticatedPrincipal,
  ): Promise<DepartmentRecord> {
    const scope = await this.dataScope.resolveDataScope(actor);
    checkDepartment(scope, input.parentId, true);
    if (input.leaderUserId) checkOwner(scope.userIds, input.leaderUserId);
    let leader: DepartmentLeaderSummary | null = null;
    let resolvedLeaderName = input.leaderName;
    if (input.leaderUserId) {
      const leaderUser = await this.users.findById(input.leaderUserId);
      if (!leaderUser) {
        throw new AppError({
          status: 400,
          code: ERROR_CODES.LEADER_USER_NOT_FOUND,
          message: '所选部门负责人不存在',
          fieldErrors: { leaderUserId: '所选部门负责人不存在' },
        });
      }
      leader = this.toLeaderSummary(leaderUser);
      resolvedLeaderName = leaderUser.displayName;
    } else if (input.leaderUserId === null) {
      resolvedLeaderName = '';
    }

    const created = await this.departments.createDepartment({
      ...input,
      leaderName: resolvedLeaderName,
    });
    await this.audit.recordBestEffort({
      actorUserId: actor.user.id,
      actorUsername: actor.user.username,
      actorDisplayName: actor.user.displayName,
      action: 'admin.department_created',
      targetType: 'department',
      targetId: created.id,
      targetLabel: `${created.name} (${created.code})`,
      status: 'success',
      ipAddress: actor.session.ipAddress,
      userAgent: actor.session.userAgent,
      detail: {
        parentId: created.parentId,
        leaderUserId: created.leaderUserId,
        enabled: created.enabled,
      },
    });
    return { ...created, leader };
  }

  async updateDepartment(
    id: string,
    input: UpdateDepartmentInput,
    actor: AuthenticatedPrincipal,
  ): Promise<DepartmentRecord> {
    const scope = await this.dataScope.resolveDataScope(actor);
    checkDepartment(scope, id, true);
    if (input.leaderUserId) checkOwner(scope.userIds, input.leaderUserId);
    if (input.parentId !== undefined && scope.departmentIds) {
      const existing = await this.departments.findById(id);
      if (existing?.parentId !== input.parentId) {
        checkDepartment(scope, input.parentId, true);
        for (const child of await this.departments.getSubtreeIds([id]))
          checkDepartment(scope, child, true);
      }
    }
    let leader: DepartmentLeaderSummary | null = null;
    let resolvedLeaderName = input.leaderName;
    if (input.leaderUserId) {
      const leaderUser = await this.users.findById(input.leaderUserId);
      if (!leaderUser) {
        throw new AppError({
          status: 400,
          code: ERROR_CODES.LEADER_USER_NOT_FOUND,
          message: '所选部门负责人不存在',
          fieldErrors: { leaderUserId: '所选部门负责人不存在' },
        });
      }
      leader = this.toLeaderSummary(leaderUser);
      resolvedLeaderName = leaderUser.displayName;
    } else if (input.leaderUserId === null) {
      resolvedLeaderName = '';
    }

    const updated = await this.departments.updateDepartment(id, {
      ...input,
      leaderName: resolvedLeaderName,
    });
    const canReadLeader =
      !updated.leaderUserId ||
      !scope.userIds ||
      scope.userIds.includes(updated.leaderUserId);
    if (!leader && updated.leaderUserId && canReadLeader) {
      const existingLeader = await this.users.findById(updated.leaderUserId);
      leader = existingLeader ? this.toLeaderSummary(existingLeader) : null;
    }
    await this.audit.recordBestEffort({
      actorUserId: actor.user.id,
      actorUsername: actor.user.username,
      actorDisplayName: actor.user.displayName,
      action: 'admin.department_updated',
      targetType: 'department',
      targetId: updated.id,
      targetLabel: `${updated.name} (${updated.code})`,
      status: 'success',
      ipAddress: actor.session.ipAddress,
      userAgent: actor.session.userAgent,
      detail: {
        parentId: updated.parentId,
        leaderUserId: updated.leaderUserId,
        enabled: updated.enabled,
      },
    });
    // AI modified: editing a visible department must preserve the same field visibility as reading its tree.
    return {
      ...updated,
      parentId:
        updated.parentId &&
        (!scope.departmentIds || scope.departmentIds.includes(updated.parentId))
          ? updated.parentId
          : null,
      ...(canReadLeader ? {} : { leaderUserId: null, leaderName: '' }),
      leader,
    };
  }

  async transferDepartmentMembers(
    input: {
      readonly userIds: readonly string[];
      readonly targetDepartmentId: string | null;
    },
    actor: AuthenticatedPrincipal,
    operationId?: string,
  ): Promise<{
    readonly updatedCount: number;
    readonly targetDepartmentId: string | null;
    readonly targetDepartmentName: string | null;
  }> {
    const scope = await this.dataScope.resolveDataScope(actor);
    checkDepartment(scope, input.targetDepartmentId, true);
    for (const userId of input.userIds) checkOwner(scope.userIds, userId);
    const uniqueIds = Array.from(
      new Set(input.userIds.map((id) => id.trim()).filter(Boolean)),
    );
    if (!uniqueIds.length || uniqueIds.length > 100) {
      throw AppError.validation('请选择 1 至 100 名成员进行部门调整');
    }

    // AI modified: persist the exact transfer count atomically, including when a connection drops.
    const fingerprint = createHash('sha256')
      .update(JSON.stringify([[...uniqueIds].sort(), input.targetDepartmentId]))
      .digest('hex');
    const { saved, created } = await this.dataSource.transaction((manager) =>
      completeOperation(
        manager,
        actor.user.id,
        'transfer-members',
        operationId,
        fingerprint,
        async () => {
          let resolvedDepartment: DepartmentRecord | null = null;
          if (input.targetDepartmentId !== null) {
            resolvedDepartment = await this.departments.findById(
              input.targetDepartmentId,
              manager,
            );
            if (!resolvedDepartment) {
              throw new AppError({
                status: 400,
                code: ERROR_CODES.DEPARTMENT_NOT_FOUND,
                message: '目标部门不存在',
              });
            }
          }
          const foundUsers = await this.users.findByIds(uniqueIds, manager);
          if (foundUsers.size !== uniqueIds.length) {
            throw new AppError({
              status: 404,
              code: ERROR_CODES.USER_NOT_FOUND,
              message: '部分所选用户不存在',
            });
          }
          const count = await this.users.updateUsersDepartment(
            uniqueIds,
            resolvedDepartment?.id ?? null,
            manager,
          );

          return {
            updatedCount: count,
            targetDepartmentId: resolvedDepartment?.id ?? null,
            targetDepartmentName: resolvedDepartment?.name ?? null,
            targetDepartmentCode: resolvedDepartment?.code ?? null,
          };
        },
      ),
    );
    const { targetDepartmentCode, ...transfer } = saved;
    const { updatedCount, targetDepartmentId, targetDepartmentName } = transfer;
    if (created)
      await this.audit.recordBestEffort({
        actorUserId: actor.user.id,
        actorUsername: actor.user.username,
        actorDisplayName: actor.user.displayName,
        action: 'admin.department_members_transferred',
        targetType: 'department',
        targetId: targetDepartmentId ?? 'unassigned',
        targetLabel: targetDepartmentId
          ? `${targetDepartmentName} (${targetDepartmentCode})`
          : '未分配部门',
        status: 'success',
        ipAddress: actor.session.ipAddress,
        userAgent: actor.session.userAgent,
        detail: {
          userIds: uniqueIds,
          updatedCount,
          targetDepartmentId: targetDepartmentId ?? null,
        },
      });

    return transfer;
  }

  async reorderDepartment(
    id: string,
    direction: DepartmentReorderDirection,
    actor: AuthenticatedPrincipal,
  ): Promise<DepartmentRecord> {
    const scope = await this.dataScope.resolveDataScope(actor);
    checkDepartment(scope, id, true);
    const updated = await this.dataSource.transaction((manager) =>
      this.departments.reorderDepartment(
        id,
        direction,
        manager,
        scope.departmentIds,
      ),
    );
    await this.audit.recordBestEffort({
      actorUserId: actor.user.id,
      actorUsername: actor.user.username,
      actorDisplayName: actor.user.displayName,
      action: 'admin.department_reordered',
      targetType: 'department',
      targetId: updated.id,
      targetLabel: `${updated.name} (${updated.code})`,
      status: 'success',
      ipAddress: actor.session.ipAddress,
      userAgent: actor.session.userAgent,
      detail: { direction, sortOrder: updated.sortOrder },
    });
    return updated;
  }

  async deleteDepartment(
    id: string,
    actor: AuthenticatedPrincipal,
  ): Promise<void> {
    checkDepartment(await this.dataScope.resolveDataScope(actor), id, true);
    const assignedUsers = await this.users.countByDepartmentId(id);
    if (assignedUsers > 0) {
      throw new AppError({
        status: 409,
        code: ERROR_CODES.DEPARTMENT_IN_USE,
        message: '该部门仍有关联用户，请先调整用户部门后再删除',
      });
    }
    const deleted = await this.departments.deleteDepartment(id);
    await this.audit.recordBestEffort({
      actorUserId: actor.user.id,
      actorUsername: actor.user.username,
      actorDisplayName: actor.user.displayName,
      action: 'admin.department_deleted',
      targetType: 'department',
      targetId: deleted.id,
      targetLabel: `${deleted.name} (${deleted.code})`,
      status: 'success',
      ipAddress: actor.session.ipAddress,
      userAgent: actor.session.userAgent,
    });
  }
}

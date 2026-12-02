import { ERROR_CODES } from '../../common/error-codes.js';
import { type ResolvedDataScope } from './data-scope.js';
import { Inject, Injectable } from '@nestjs/common';
import { AppError } from '../../common/app-error.js';
import type {
  CreateRoleInput,
  UpdateRoleInput,
} from '../access/access.types.js';
import { DepartmentsService } from '../departments/departments.service.js';
import { UsersService } from '../users/users.service.js';
import type { AuthenticatedPrincipal } from './identity.types.js';

@Injectable()
export class DataScopeService {
  constructor(
    @Inject(DepartmentsService)
    private readonly departments: DepartmentsService,
    @Inject(UsersService) private readonly users: UsersService,
  ) {}

  // AI modified: resolve current role and membership on every scoped operation.
  async resolveDataScope(
    actor: AuthenticatedPrincipal,
  ): Promise<ResolvedDataScope> {
    const mode = actor.role.dataScope;
    if (actor.isSuperAdmin || mode === 'all') return { mode: 'all' };
    const ownDept = actor.user.departmentId;
    const selected =
      mode === 'custom'
        ? [
            ...(
              await this.departments.findByIds(actor.role.customDeptIds)
            ).keys(),
          ]
        : mode === 'dept_and_sub' && ownDept
          ? await this.departments.getSubtreeIds([ownDept])
          : mode === 'dept' && ownDept
            ? [ownDept]
            : [];
    if (!selected.length)
      return {
        mode: 'self',
        departmentIds: ownDept ? [ownDept] : [],
        userIds: [actor.user.id],
      };
    const members = await this.users.listDepartmentMemberIds(selected);
    return {
      mode,
      departmentIds: selected,
      userIds: [...new Set([...members, actor.user.id])],
    };
  }

  async validateScopeDepartments(input: CreateRoleInput | UpdateRoleInput) {
    if (
      input.dataScope === 'custom' &&
      (await this.departments.findByIds(input.customDeptIds ?? [])).size !==
        input.customDeptIds?.length
    )
      throw new AppError({
        status: 400,
        code: ERROR_CODES.VALIDATION_FAILED,
        message: '所选部门已失效',
      });
  }
}

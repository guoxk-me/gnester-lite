import { ERROR_CODES } from '../../common/error-codes.js';
import { AppError } from '../../common/app-error.js';
import { DATA_SCOPES, type DataScope } from '../access/access.types.js';
export interface ResolvedDataScope {
  mode: DataScope;
  departmentIds?: readonly string[];
  userIds?: readonly string[];
}
export function denied(): never {
  throw new AppError({
    status: 403,
    code: ERROR_CODES.DATA_SCOPE_DENIED,
    message: '当前数据范围不允许访问该记录',
  });
}
export function checkDepartment(
  scope: ResolvedDataScope,
  id: string | null | undefined,
  write = false,
) {
  if (
    scope.departmentIds &&
    ((write && scope.mode === 'self') ||
      !id ||
      !scope.departmentIds.includes(id))
  )
    denied();
}
export function checkOwner(
  ids: readonly string[] | undefined,
  id: string | null | undefined,
) {
  if (ids && (!id || !ids.includes(id))) denied();
}
export function readRoleScope(input: Record<string, unknown>): {
  dataScope?: DataScope;
  customDeptIds?: string[];
} {
  if (input.dataScope === undefined && input.customDeptIds === undefined)
    return {};
  const mode = DATA_SCOPES.find((scope) => scope === input.dataScope);
  if (!mode)
    throw new AppError({
      status: 400,
      code: ERROR_CODES.VALIDATION_FAILED,
      message: '数据范围无效',
    });
  if (mode !== 'custom') return { dataScope: mode, customDeptIds: [] };
  const ids = input.customDeptIds;
  if (
    !Array.isArray(ids) ||
    !ids.length ||
    !ids.every(
      (id): id is string =>
        typeof id === 'string' &&
        /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id),
    )
  )
    throw new AppError({
      status: 400,
      code: ERROR_CODES.VALIDATION_FAILED,
      message: '请选择有效部门',
    });
  return { dataScope: mode, customDeptIds: [...new Set<string>(ids)] };
}

import { ERROR_CODES } from '../../common/error-codes.js';
import { AppError } from '../../common/app-error.js';
import type { DataScope } from '../access/access.types.js';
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

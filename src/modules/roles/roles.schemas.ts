import { z } from 'zod';
import { isUuid, asRecord } from '../../common/request-parsers.js';
import { withValidationMessage } from '../../common/schema-validation.pipe.js';
import {
  codeField,
  trimmedString,
  rawText,
} from '../../common/request-fields.js';
import { AppError } from '../../common/app-error.js';
import { DATA_SCOPES, type DataScope } from '../access/access.types.js';

// AI modified: malformed entries must not be silently discarded as an empty grant list.
const grant = z.union(
  [
    z
      .string()
      .regex(/^[^:]+:[^:]+$/)
      .transform((key) => {
        const [action, subject] = key.split(':');
        return { action, subject };
      }),
    z.object({ action: z.string().min(1), subject: z.string().min(1) }),
  ],
  { error: '权限格式无效' },
);
const permissionsField = z.array(grant, { error: '权限须为数组' });

function readRoleScope(input: Record<string, unknown>): {
  dataScope?: DataScope;
  customDeptIds?: string[];
} {
  if (input.dataScope === undefined && input.customDeptIds === undefined)
    return {};
  const mode = DATA_SCOPES.find((scope) => scope === input.dataScope);
  if (!mode) throw AppError.validation('数据范围无效');
  if (mode !== 'custom') return { dataScope: mode, customDeptIds: [] };
  const ids = input.customDeptIds;
  if (
    !Array.isArray(ids) ||
    !ids.length ||
    !ids.every((id): id is string => typeof id === 'string' && isUuid(id))
  )
    throw AppError.validation('请选择有效部门');
  return { dataScope: mode, customDeptIds: [...new Set<string>(ids)] };
}

// AI modified: create and edit share the same field constraints and defaults.
const roleFields = {
  name: trimmedString(64, '角色名称不能为空且不超过 64 个字符'),
  description: rawText.optional(),
  permissions: permissionsField.optional(),
  dataScope: z.unknown().optional(),
  customDeptIds: z.unknown().optional(),
};

export const createRoleSchema = withValidationMessage(
  z.preprocess(
    asRecord,
    z
      .object({
        code: codeField('角色编码须以小写字母开头，长度 2-64 位'),
        ...roleFields,
        description: rawText,
        permissions: permissionsField.default([]),
      })
      .transform(({ code, name, description, permissions, ...scope }) => ({
        code,
        name,
        description,
        permissions,
        ...readRoleScope(scope),
      })),
  ),
  '角色参数校验未通过',
);
export type CreateRolePayload = z.infer<typeof createRoleSchema>;

export const updateRoleSchema = z.preprocess(
  asRecord,
  z
    .object(roleFields)
    .transform(({ name, description, permissions, ...scope }) => ({
      name,
      description,
      permissions,
      ...readRoleScope(scope),
    })),
);
export type UpdateRolePayload = z.infer<typeof updateRoleSchema>;

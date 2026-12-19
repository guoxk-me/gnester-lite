import { z } from 'zod';
import { asRecord } from '../../common/request-parsers.js';
import { withValidationMessage } from '../../common/schema-validation.pipe.js';
import {
  paginationSchema,
  queryText,
  enabledOnlyFilter,
  optionalIdFilter,
  EMAIL_PATTERN,
  enabledFlag,
  optionalTrimmedText,
  uuidField,
  nullableIdField,
  trimmedString,
} from '../../common/request-fields.js';

const nullableEmailField = z.preprocess((value) => {
  if (value === null || value === '' || value === undefined) return null;
  return typeof value === 'string' ? value.trim() : null;
}, z.string().regex(EMAIL_PATTERN, '请输入有效的邮箱地址').nullable());

// AI modified: create and edit share the same field constraints and defaults.
const userFields = {
  displayName: trimmedString(64, '姓名不能为空且不超过 64 个字符'),
  roleId: optionalTrimmedText
    .pipe(z.string().min(1, '请选择角色'))
    .pipe(uuidField),
  departmentId: nullableIdField,
  enabled: enabledFlag,
  email: nullableEmailField,
};

export const createUserSchema = withValidationMessage(
  z.preprocess(
    asRecord,
    z.object({
      username: trimmedString(64, '用户名不能为空且不超过 64 个字符'),
      ...userFields,
    }),
  ),
  '用户参数校验未通过',
);
export type CreateUserPayload = z.infer<typeof createUserSchema>;

export const updateUserSchema = withValidationMessage(
  z.preprocess(asRecord, z.object(userFields)),
  '用户参数校验未通过',
);
export type UpdateUserPayload = z.infer<typeof updateUserSchema>;

// AI modified: keep scope and department expansion out of user-supplied filters.
export const userListSchema = paginationSchema().and(
  z.object({
    keyword: queryText,
    enabledOnly: enabledOnlyFilter,
    roleId: optionalIdFilter,
    departmentId: optionalIdFilter,
  }),
);
export type UserListFilters = z.infer<typeof userListSchema>;

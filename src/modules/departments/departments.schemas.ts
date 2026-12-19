import { z } from 'zod';
import { asRecord, parseNullableId } from '../../common/request-parsers.js';
import { withValidationMessage } from '../../common/schema-validation.pipe.js';
import {
  paginationSchema,
  queryText,
  codeField,
  enabledFlag,
  nullableIdField,
  optionalTrimmedText,
  sortOrderField,
  trimmedString,
  uuidField,
} from '../../common/request-fields.js';

export const transferMembersSchema = z.preprocess(
  asRecord,
  z.object({
    userIds: z.array(uuidField, { error: '请选择有效用户' }).default([]),
    targetDepartmentId: nullableIdField,
  }),
);
export type TransferMembersPayload = z.infer<typeof transferMembersSchema>;

// AI modified: an omitted leader preserves the current assignment, while null clears it.
const departmentFields = {
  parentId: nullableIdField,
  name: trimmedString(64, '部门名称不能为空且不超过 64 个字符'),
  leaderUserId: nullableIdField.optional(),
  leaderName: optionalTrimmedText,
  description: optionalTrimmedText,
  sortOrder: sortOrderField,
  enabled: enabledFlag,
};

export const createDepartmentSchema = withValidationMessage(
  z.preprocess(
    asRecord,
    z.object({
      code: codeField('部门编码须以小写字母开头，长度 2-64 位'),
      ...departmentFields,
    }),
  ),
  '部门参数校验未通过',
);
export type CreateDepartmentPayload = z.infer<typeof createDepartmentSchema>;

export const reorderDepartmentSchema = z.preprocess(
  asRecord,
  z.object({
    direction: z.enum(['up', 'down'], {
      message: '排序方向仅支持 up 或 down',
    }),
  }),
);
export type ReorderDepartmentPayload = z.infer<typeof reorderDepartmentSchema>;

const departmentEdit = z.object(departmentFields);
export const updateDepartmentSchema = z.unknown().transform((body, ctx) => {
  const input = asRecord(body);
  // AI modified: moving a department must not apply full-edit defaults to its other fields.
  if (Object.keys(input).length === 1 && Object.hasOwn(input, 'parentId')) {
    const parentId = parseNullableId(input.parentId);
    if (input.parentId === null) return { parentId: null };
    const move = uuidField.safeParse(parentId);
    if (move.success) return { parentId: move.data };
    ctx.addIssue({
      code: 'custom',
      path: ['parentId'],
      message: '请选择有效的上级部门',
    });
    return z.NEVER;
  }
  const edit = departmentEdit.safeParse(input);
  if (edit.success) return edit.data;
  for (const { path, message } of edit.error.issues)
    ctx.addIssue({ code: 'custom', path, message });
  return z.NEVER;
});
export type UpdateDepartmentPayload = z.infer<typeof updateDepartmentSchema>;

// AI modified: members include descendants by default and have no page-number cap.
export const departmentMembersSchema = paginationSchema({
  maxPage: Infinity,
}).and(
  z.object({
    keyword: queryText,
    includeChildren: queryText.transform(
      (flag) => flag !== '0' && flag !== 'false',
    ),
  }),
);
export type DepartmentMembersQuery = z.infer<typeof departmentMembersSchema>;

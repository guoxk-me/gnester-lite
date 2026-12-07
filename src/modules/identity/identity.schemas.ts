import { z } from 'zod';
import {
  asRecord,
  parseNullableId,
  parseSortOrder,
  parseStringArray,
} from '../../common/request-parsers.js';
import { withValidationMessage } from '../../common/schema-validation.pipe.js';
import type { PermissionGrant } from '../access/access.types.js';
import { DICT_COLORS, type DictColor } from '../dicts/dicts.types.js';
import {
  ANNOUNCEMENT_TARGET_SCOPES,
  type AnnouncementTargetScope,
} from '../notifications/notifications.types.js';
import { readRoleScope } from './data-scope.js';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CODE_PATTERN = /^[a-z][a-z0-9_-]{1,63}$/;
const DICT_COLOR_SET = new Set<string>(DICT_COLORS);
const ANNOUNCEMENT_SCOPE_SET = new Set<string>(ANNOUNCEMENT_TARGET_SCOPES);

const trimmedString = (max: number, message: string) =>
  z.preprocess(
    (value) => (typeof value === 'string' ? value.trim() : ''),
    z.string().min(1, message).max(max, message),
  );

const optionalTrimmedText = z.preprocess(
  (value) => (typeof value === 'string' ? value.trim() : ''),
  z.string(),
);

const rawText = z.preprocess(
  (value) => (typeof value === 'string' ? value : ''),
  z.string(),
);

const enabledFlag = z.preprocess(
  (value) => (typeof value === 'boolean' ? value : true),
  z.boolean(),
);

const nullableIdField = z.preprocess(parseNullableId, z.string().nullable());

const nullableEmailField = z.preprocess((value) => {
  if (value === null || value === '' || value === undefined) return null;
  return typeof value === 'string' ? value.trim() : null;
}, z.string().regex(EMAIL_PATTERN, '请输入有效的邮箱地址').nullable());

const sortOrderField = z.preprocess(parseSortOrder, z.number());

function parsePermissions(raw: unknown): PermissionGrant[] {
  if (!Array.isArray(raw)) return [];
  const grants: PermissionGrant[] = [];
  for (const entry of raw) {
    if (typeof entry === 'string' && entry.includes(':')) {
      const [action, subject] = entry.split(':');
      if (action && subject) grants.push({ action, subject });
    } else if (
      typeof entry === 'object' &&
      entry !== null &&
      typeof (entry as Record<string, unknown>).action === 'string' &&
      typeof (entry as Record<string, unknown>).subject === 'string'
    ) {
      grants.push({
        action: String((entry as Record<string, unknown>).action),
        subject: String((entry as Record<string, unknown>).subject),
      });
    }
  }
  return grants;
}

export const createUserSchema = withValidationMessage(
  z.preprocess(
    asRecord,
    z.object({
      username: trimmedString(64, '用户名不能为空且不超过 64 个字符'),
      displayName: trimmedString(64, '姓名不能为空且不超过 64 个字符'),
      roleId: z.preprocess(
        (value) => (typeof value === 'string' ? value.trim() : ''),
        z.string().min(1, '请选择角色'),
      ),
      departmentId: nullableIdField,
      enabled: enabledFlag,
      email: nullableEmailField,
    }),
  ),
  '用户参数校验未通过',
);
export type CreateUserPayload = z.infer<typeof createUserSchema>;

export const updateUserSchema = withValidationMessage(
  z.preprocess(
    asRecord,
    z.object({
      displayName: trimmedString(64, '姓名不能为空且不超过 64 个字符'),
      roleId: z.preprocess(
        (value) => (typeof value === 'string' ? value.trim() : ''),
        z.string().min(1, '请选择角色'),
      ),
      departmentId: nullableIdField,
      enabled: enabledFlag,
      email: nullableEmailField,
    }),
  ),
  '用户参数校验未通过',
);
export type UpdateUserPayload = z.infer<typeof updateUserSchema>;

export const createRoleSchema = withValidationMessage(
  z.preprocess(
    asRecord,
    z
      .object({
        code: z.preprocess(
          (value) => (typeof value === 'string' ? value.trim() : ''),
          z
            .string()
            .regex(CODE_PATTERN, '角色编码须以小写字母开头，长度 2-64 位'),
        ),
        name: trimmedString(64, '角色名称不能为空且不超过 64 个字符'),
        description: rawText,
        permissions: z.unknown().transform(parsePermissions),
        dataScope: z.unknown().optional(),
        customDeptIds: z.unknown().optional(),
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
    .object({
      name: trimmedString(64, '角色名称不能为空且不超过 64 个字符'),
      description: rawText,
      permissions: z.unknown().transform(parsePermissions),
      dataScope: z.unknown().optional(),
      customDeptIds: z.unknown().optional(),
    })
    .transform(({ name, description, permissions, ...scope }) => ({
      name,
      description,
      permissions,
      ...readRoleScope(scope),
    })),
);
export type UpdateRolePayload = z.infer<typeof updateRoleSchema>;

export const transferMembersSchema = z.preprocess(
  asRecord,
  z.object({
    userIds: z.preprocess(
      (value) =>
        Array.isArray(value)
          ? value.filter((item): item is string => typeof item === 'string')
          : [],
      z.array(z.string()),
    ),
    targetDepartmentId: nullableIdField,
  }),
);
export type TransferMembersPayload = z.infer<typeof transferMembersSchema>;

export const createDepartmentSchema = withValidationMessage(
  z.preprocess(
    asRecord,
    z
      .object({
        parentId: nullableIdField,
        code: z.preprocess(
          (value) => (typeof value === 'string' ? value.trim() : ''),
          z
            .string()
            .regex(CODE_PATTERN, '部门编码须以小写字母开头，长度 2-64 位'),
        ),
        name: trimmedString(64, '部门名称不能为空且不超过 64 个字符'),
        leaderUserId: z.unknown().optional(),
        leaderName: optionalTrimmedText,
        description: optionalTrimmedText,
        sortOrder: sortOrderField,
        enabled: enabledFlag,
      })
      .passthrough()
      .transform((data) => ({
        parentId: data.parentId,
        code: data.code,
        name: data.name,
        leaderUserId: Object.hasOwn(data, 'leaderUserId')
          ? parseNullableId(data.leaderUserId)
          : undefined,
        leaderName: data.leaderName,
        sortOrder: data.sortOrder,
        enabled: data.enabled,
        description: data.description,
      })),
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

export type UpdateDepartmentPayload =
  | { readonly parentId: string | null }
  | {
      readonly parentId: string | null;
      readonly name: string;
      readonly leaderUserId: string | null | undefined;
      readonly leaderName: string;
      readonly sortOrder: number;
      readonly enabled: boolean;
      readonly description: string;
    };

export const updateDepartmentSchema = z.preprocess(
  asRecord,
  z
    .record(z.string(), z.unknown())
    .transform((input, ctx): UpdateDepartmentPayload => {
      const parentId = parseNullableId(input.parentId);
      // AI modified: a parent-only PATCH uses the same permission, cycle checks and audit trail as an edit.
      if (
        Object.keys(input).length === 1 &&
        (input.parentId === null || parentId !== null)
      ) {
        return { parentId };
      }
      const name = typeof input.name === 'string' ? input.name.trim() : '';
      if (!name || name.length > 64) {
        ctx.addIssue({
          code: 'custom',
          path: ['name'],
          message: '部门名称不能为空且不超过 64 个字符',
        });
        return z.NEVER;
      }
      return {
        parentId,
        name,
        leaderUserId: Object.hasOwn(input, 'leaderUserId')
          ? parseNullableId(input.leaderUserId)
          : undefined,
        leaderName:
          typeof input.leaderName === 'string' ? input.leaderName.trim() : '',
        sortOrder: parseSortOrder(input.sortOrder),
        enabled: typeof input.enabled === 'boolean' ? input.enabled : true,
        description:
          typeof input.description === 'string' ? input.description.trim() : '',
      };
    }),
);

export const createDictTypeSchema = withValidationMessage(
  z.preprocess(
    asRecord,
    z.object({
      code: z.preprocess(
        (value) => (typeof value === 'string' ? value.trim() : ''),
        z
          .string()
          .regex(CODE_PATTERN, '字典编码须以小写字母开头，长度 2-64 位'),
      ),
      name: trimmedString(64, '字典名称不能为空且不超过 64 个字符'),
      description: optionalTrimmedText,
      enabled: enabledFlag,
    }),
  ),
  '字典类型参数校验未通过',
);
export type CreateDictTypePayload = z.infer<typeof createDictTypeSchema>;

export const updateDictTypeSchema = z.preprocess(
  asRecord,
  z.object({
    name: trimmedString(64, '字典名称不能为空且不超过 64 个字符'),
    description: optionalTrimmedText,
    enabled: enabledFlag,
  }),
);
export type UpdateDictTypePayload = z.infer<typeof updateDictTypeSchema>;

export const writeDictItemSchema = withValidationMessage(
  z.preprocess(
    asRecord,
    z.object({
      label: trimmedString(64, '标签不能为空且不超过 64 个字符'),
      value: trimmedString(64, '键值不能为空且不超过 64 个字符'),
      description: optionalTrimmedText,
      sortOrder: sortOrderField,
      color: z.preprocess(
        (value): DictColor =>
          typeof value === 'string' && DICT_COLOR_SET.has(value)
            ? (value as DictColor)
            : 'default',
        z.enum(DICT_COLORS),
      ),
      enabled: enabledFlag,
    }),
  ),
  '字典项参数校验未通过',
);
export type WriteDictItemPayload = z.infer<typeof writeDictItemSchema>;

// AI modified: inline ordering writes just the sort field even if another editor changed the label.
export const patchDictItemSchema = z.union([
  z.strictObject({ sortOrder: z.number().int().min(-9999).max(9999) }),
  writeDictItemSchema,
]);
export type PatchDictItemPayload = z.infer<typeof patchDictItemSchema>;

export const publishAnnouncementSchema = withValidationMessage(
  z.preprocess(
    asRecord,
    z
      .object({
        title: trimmedString(120, '公告标题不能为空且不超过 120 个字符'),
        content: trimmedString(5000, '公告内容不能为空且不超过 5000 个字符'),
        category: z.preprocess(
          (value) =>
            typeof value === 'string' && value.trim()
              ? value.trim()
              : 'announcement',
          z.string().max(64, '通知分类长度不能超过 64 个字符'),
        ),
        targetScope: z.preprocess((value): AnnouncementTargetScope => {
          const raw = typeof value === 'string' ? value.trim() : 'all';
          return ANNOUNCEMENT_SCOPE_SET.has(raw)
            ? (raw as AnnouncementTargetScope)
            : 'all';
        }, z.enum(ANNOUNCEMENT_TARGET_SCOPES)),
        targetIds: z.preprocess(parseStringArray, z.array(z.string())),
        linkUrl: z.preprocess(
          (value) =>
            typeof value === 'string' && value.trim() ? value.trim() : null,
          z
            .string()
            .refine(
              (url) => url.startsWith('/') && url.length <= 255,
              '站内链接须以 / 开头且不超过 255 个字符',
            )
            .nullable(),
        ),
      })
      .superRefine((data, ctx) => {
        if (data.targetScope !== 'all' && !data.targetIds.length) {
          ctx.addIssue({
            code: 'custom',
            path: ['targetIds'],
            message:
              data.targetScope === 'roles'
                ? '请至少选择一个目标角色'
                : data.targetScope === 'departments'
                  ? '请至少选择一个目标部门'
                  : '请至少选择一个目标用户',
          });
        }
      }),
  ),
  '公告参数校验未通过',
);
export type PublishAnnouncementPayload = z.infer<
  typeof publishAnnouncementSchema
>;

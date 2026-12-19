import { z } from 'zod';
import { asRecord } from '../../common/request-parsers.js';
import {
  paginationSchema,
  queryText,
  enabledOnlyFilter,
  codeField,
  enabledFlag,
  optionalTrimmedText,
  sortOrderField,
  trimmedString,
} from '../../common/request-fields.js';
import { withValidationMessage } from '../../common/schema-validation.pipe.js';
import { DICT_COLORS, type DictColor } from './dicts.types.js';

const DICT_COLOR_SET = new Set<string>(DICT_COLORS);

// AI modified: create and edit share the same field constraints and defaults.
const dictTypeFields = {
  name: trimmedString(64, '字典名称不能为空且不超过 64 个字符'),
  description: optionalTrimmedText,
  enabled: enabledFlag,
};

export const createDictTypeSchema = withValidationMessage(
  z.preprocess(
    asRecord,
    z.object({
      code: codeField('字典编码须以小写字母开头，长度 2-64 位'),
      ...dictTypeFields,
    }),
  ),
  '字典类型参数校验未通过',
);
export type CreateDictTypePayload = z.infer<typeof createDictTypeSchema>;

export const updateDictTypeSchema = z.preprocess(
  asRecord,
  z.object(dictTypeFields),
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

// AI modified: choose one edit mode before validation so field errors keep their original paths.
export const patchDictItemSchema = withValidationMessage(
  z.unknown().transform((body, ctx) => {
    const input = asRecord(body);
    if (Object.hasOwn(input, 'sortOrder') && Object.keys(input).length === 1) {
      const { sortOrder } = input;
      if (
        typeof sortOrder === 'number' &&
        Number.isInteger(sortOrder) &&
        Math.abs(sortOrder) <= 9999
      )
        return { sortOrder };
      ctx.addIssue({
        code: 'custom',
        path: ['sortOrder'],
        message: '排序须为 -9999 到 9999 之间的整数',
      });
      return z.NEVER;
    }
    const edit = writeDictItemSchema.safeParse(body);
    if (edit.success) return edit.data;
    for (const { path, message } of edit.error.issues)
      ctx.addIssue({ code: 'custom', path, message });
    return z.NEVER;
  }),
  '字典项参数校验未通过',
);
export type PatchDictItemPayload = z.infer<typeof patchDictItemSchema>;

export const dictTypeFilters = z.object({
  keyword: queryText,
  enabledOnly: enabledOnlyFilter,
});
export type DictTypeFilters = z.infer<typeof dictTypeFilters>;
export const dictItemFilters = paginationSchema({ defaultPageSize: 50 }).and(
  dictTypeFilters,
);
export type DictItemFilters = z.infer<typeof dictItemFilters>;

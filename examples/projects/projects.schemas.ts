import { z } from 'zod';
import { trimmedString } from '../../src/common/request-fields.js';
import { withValidationMessage } from '../../src/common/schema-validation.pipe.js';

const fields = z.strictObject({
  title: trimmedString(120, '标题不能为空且最多 120 个字符'),
  enabled: z.boolean({ error: '启用状态须为布尔值' }),
});

export const createProjectSchema = withValidationMessage(
  fields.extend({ enabled: fields.shape.enabled.default(true) }),
  '请检查新增内容',
);

// AI modified: a partial update must not reset an omitted flag or accept an empty write.
export const updateProjectSchema = fields
  .partial()
  .refine((changes) => Object.keys(changes).length > 0, '请至少修改一个字段');

export type CreateProjectInput = z.infer<typeof createProjectSchema>;
export type UpdateProjectInput = z.infer<typeof updateProjectSchema>;

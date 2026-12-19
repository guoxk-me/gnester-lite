import { z } from 'zod';
import { paginationSchema__FILTER_IMPORT__ } from '../../common/request-fields.js';
import { withValidationMessage } from '../../common/schema-validation.pipe.js';

export const listSchema = paginationSchema({ maxPage: 100000 })__QUERY_SCHEMA__;
export type ListQuery = z.infer<typeof listSchema>;

const fields = z.object({
  __FIELDS__
}, {error:'请求内容无效'});

// AI modified: only creation supplies defaults. A patch must contain an editable field.
export const createSchema = withValidationMessage(
  fields__DEFAULTS__,
  error => error.fieldErrors ? '字段无效' : error.safeMessage,
);
export const updateSchema = fields.partial().refine(
  changes => Object.keys(changes).length > 0, '请至少修改一个字段',
);
export type CreateInput = z.infer<typeof createSchema>;
export type UpdateInput = z.infer<typeof updateSchema>;

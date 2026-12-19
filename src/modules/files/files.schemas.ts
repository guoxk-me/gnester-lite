import { withValidationMessage } from '../../common/schema-validation.pipe.js';
import {
  paginationSchema,
  optionalFilter,
} from '../../common/request-fields.js';
import { z } from 'zod';

export const fileListSchema = withValidationMessage(
  paginationSchema().and(
    z.object({
      kind: optionalFilter,
      usage: optionalFilter,
      id: optionalFilter,
      keyword: optionalFilter,
      category: optionalFilter,
      mimePrefix: optionalFilter,
    }),
  ),
  '文件筛选参数无效',
);
export type FileListFilters = z.infer<typeof fileListSchema>;

import { withValidationMessage } from '../../common/schema-validation.pipe.js';
import { paginationSchema } from '../../common/request-fields.js';
import { runStatuses, runTriggers } from './jobs.types.js';
import { z } from 'zod';

export const jobRunsSchema = withValidationMessage(
  paginationSchema().and(
    z.object({
      status: z.enum(runStatuses, { error: 'Invalid status' }).optional(),
      triggerType: z.enum(runTriggers, { error: 'Invalid trigger' }).optional(),
    }),
  ),
  '筛选条件无效',
);
export type JobRunFilters = z.infer<typeof jobRunsSchema>;

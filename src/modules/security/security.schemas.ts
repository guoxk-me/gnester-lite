import { paginationSchema, queryText } from '../../common/request-fields.js';
import { z } from 'zod';

export const failedLoginsSchema = paginationSchema({ safeInteger: true }).and(
  z.object({
    keyword: queryText,
    ipAddress: queryText,
    reason: queryText,
    dateFrom: queryText,
    dateTo: queryText,
  }),
);
export type FailedLoginFilters = z.infer<typeof failedLoginsSchema>;

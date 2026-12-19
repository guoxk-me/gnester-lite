import { paginationSchema, queryText } from '../../common/request-fields.js';
import { z } from 'zod';

// AI modified: CSV and list queries must filter the same records. Actor IDs come only from the service.
export const auditFiltersSchema = z.object({
  keyword: queryText,
  action: queryText,
  status: queryText.transform((status) =>
    status === 'success' || status === 'failure' ? status : undefined,
  ),
  dateFrom: queryText,
  dateTo: queryText,
});
export type AuditFilters = z.infer<typeof auditFiltersSchema>;
export const auditListSchema = paginationSchema().and(auditFiltersSchema);
export type AuditListFilters = z.infer<typeof auditListSchema>;

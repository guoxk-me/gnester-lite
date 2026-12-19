import { expect, it } from 'vitest';
import { auditFiltersSchema, auditListSchema } from './audit.schemas.js';

it('shares the public audit filters but keeps pagination and actor scope out of exports', () => {
  const filters = {
    keyword: 'example',
    action: 'auth.login',
    status: 'success',
    dateFrom: '2026-01-01',
    dateTo: '2026-01-31',
  };
  const query = {
    ...filters,
    page: '2',
    pageSize: '10',
    actorIds: ['other'],
    actions: ['auth.logout'],
  };
  expect(auditFiltersSchema.parse(query)).toStrictEqual(filters);
  expect(auditListSchema.parse(query)).toStrictEqual({
    ...filters,
    page: 2,
    pageSize: 10,
  });
});

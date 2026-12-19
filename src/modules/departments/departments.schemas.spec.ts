import { expect, it } from 'vitest';
import {
  createDepartmentSchema,
  departmentMembersSchema,
  updateDepartmentSchema,
} from './departments.schemas.js';

it('preserves the uncapped member page and default descendant selection', () => {
  expect(
    departmentMembersSchema.parse({ page: '10001', pageSize: '150' }),
  ).toEqual({
    page: 10001,
    pageSize: 100,
    includeChildren: true,
  });
  for (const includeChildren of ['0', 'false']) {
    expect(
      departmentMembersSchema.parse({ includeChildren }).includeChildren,
    ).toBe(false);
  }
});

it('shares department defaults without overwriting unrelated fields during a move', () => {
  const defaults = {
    name: 'Team',
    parentId: null,
    enabled: true,
    description: '',
    leaderName: '',
    sortOrder: 0,
  };
  expect(
    createDepartmentSchema.parse({ name: ' Team ', code: ' team ' }),
  ).toEqual({ ...defaults, code: 'team' });
  expect(updateDepartmentSchema.parse({ name: ' Team ' })).toEqual(defaults);
  expect(
    updateDepartmentSchema.parse({ name: 'Team', leaderUserId: '' }),
  ).toEqual({ ...defaults, leaderUserId: null });
  expect(updateDepartmentSchema.parse({ parentId: null })).toEqual({
    parentId: null,
  });
  expect(updateDepartmentSchema.safeParse({ parentId: '' }).success).toBe(
    false,
  );
});

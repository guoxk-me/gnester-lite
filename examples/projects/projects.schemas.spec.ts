import { expect, it } from 'vitest';
import {
  createProjectSchema,
  updateProjectSchema,
} from './projects.schemas.js';

it('defaults enabled on creation only', () => {
  expect(createProjectSchema.parse({ title: ' Demo ' })).toEqual({
    title: 'Demo',
    enabled: true,
  });
  expect(updateProjectSchema.parse({ title: ' New ' })).toStrictEqual({
    title: 'New',
  });
  expect(updateProjectSchema.parse({ enabled: false })).toStrictEqual({
    enabled: false,
  });
});

it('rejects unknown fields, empty patches and invalid titles', () => {
  for (const changes of [
    {},
    { id: 'other' },
    { enabled: 'false' },
    { title: ' ' },
    { title: 'x'.repeat(121) },
  ]) {
    expect(updateProjectSchema.safeParse(changes).success).toBe(false);
  }
});

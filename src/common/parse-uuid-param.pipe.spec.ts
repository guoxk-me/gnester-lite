import { describe, expect, it } from 'vitest';
import { ParseUuidParamPipe } from './parse-uuid-param.pipe.js';

describe('ParseUuidParamPipe', () => {
  const pipe = new ParseUuidParamPipe();

  it('passes valid RFC UUIDs unchanged', async () => {
    const id = '550e8400-e29b-41d4-a716-446655440000';
    await expect(
      pipe.transform(id, { type: 'param', data: 'id' }),
    ).resolves.toBe(id);
  });

  it('throws a unified AppError for non-UUID params', async () => {
    await expect(
      pipe.transform('not-a-uuid', { type: 'param', data: 'id' }),
    ).rejects.toMatchObject({
      status: 400,
      code: 'VALIDATION_FAILED',
      safeMessage: '无效的资源标识',
    });
  });
});

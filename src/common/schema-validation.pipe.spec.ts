import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  AppSchemaValidationPipe,
  withValidationMessage,
} from './schema-validation.pipe.js';

describe('AppSchemaValidationPipe', () => {
  const pipe = new AppSchemaValidationPipe();

  it('transforms valid payloads using Standard Schema', async () => {
    const schema = z.object({
      name: z.string().trim().min(1),
    });
    await expect(
      pipe.transform({ name: '  alice  ' }, { type: 'body', schema }),
    ).resolves.toEqual({ name: 'alice' });
  });

  it('retains the first message for each field, even for repeated nested issues', async () => {
    const schema = z.object({
      rows: z.array(z.string().min(3, '行内容过短').regex(/^ok/, '格式错误')),
    });
    await expect(
      pipe.transform({ rows: ['x', 'y'] }, { type: 'body', schema }),
    ).rejects.toMatchObject({
      status: 400,
      code: 'VALIDATION_FAILED',
      safeMessage: '请求参数校验未通过',
      fieldErrors: { rows: '行内容过短' },
    });
  });

  it('passes through parameters without a schema unchanged', async () => {
    const raw = { anything: true };
    await expect(pipe.transform(raw, { type: 'body' })).resolves.toBe(raw);
  });

  it('maps Standard Schema issues into unified AppError with fieldErrors and custom message', async () => {
    const schema = withValidationMessage(
      z.object({
        username: z.string().min(1, '用户名不能为空'),
        roleId: z.string().min(1, '请选择角色'),
      }),
      '用户参数校验未通过',
    );
    await expect(
      pipe.transform({ username: '', roleId: '' }, { type: 'body', schema }),
    ).rejects.toMatchObject({
      status: 400,
      code: 'VALIDATION_FAILED',
      safeMessage: '用户参数校验未通过',
      fieldErrors: {
        username: '用户名不能为空',
        roleId: '请选择角色',
      },
    });
  });

  it('uses the single issue message directly when no custom summary message is registered', async () => {
    const schema = z.object({
      direction: z.enum(['up', 'down'], {
        message: '排序方向仅支持 up 或 down',
      }),
    });
    await expect(
      pipe.transform({ direction: 'left' }, { type: 'body', schema }),
    ).rejects.toMatchObject({
      status: 400,
      code: 'VALIDATION_FAILED',
      safeMessage: '排序方向仅支持 up 或 down',
      fieldErrors: { direction: '排序方向仅支持 up 或 down' },
    });
  });
});

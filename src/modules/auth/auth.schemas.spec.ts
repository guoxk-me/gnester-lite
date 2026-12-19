import { describe, expect, it } from 'vitest';
import { schemaPipe } from '../../common/schema-validation.pipe.js';
import {
  activitySchema,
  authenticatorSchema,
  loginSchema,
  profileSchema,
  recoveryCodeSchema,
} from './auth.schemas.js';

describe('account request contracts', () => {
  it('accepts an omitted remember flag and leaves credentials untouched', () => {
    const credentials = { username: ' alice ', password: ' secret ' };
    expect(loginSchema.parse(credentials)).toEqual({
      ...credentials,
      remember: false,
    });
    expect(
      loginSchema.parse({ ...credentials, remember: 'true', otpCode: 123456 }),
    ).toEqual({
      ...credentials,
      remember: false,
    });
    expect(
      loginSchema.parse({ ...credentials, remember: true, otpCode: '001234' }),
    ).toEqual({
      ...credentials,
      remember: true,
      otpCode: '001234',
    });
  });

  it('leaves non-form login failures to the account service', () => {
    for (const body of [null, [], ['user', 'password'], 'text']) {
      expect(loginSchema.parse(body)).toEqual({
        username: '',
        password: '',
        remember: false,
      });
    }
  });

  it('reports all invalid fields before attempting an authenticator change', async () => {
    await expect(
      schemaPipe(authenticatorSchema).transform(
        { action: 'enable' },
        { type: 'body' },
      ),
    ).rejects.toMatchObject({
      status: 400,
      code: 'VALIDATION_FAILED',
      safeMessage: '请输入有效的账号安全设置',
      fieldErrors: {
        password: '请输入当前密码',
        otpCode: '请输入六位认证器验证码',
        secret: '请输入有效的认证器密钥',
      },
    });
  });

  it('accepts an omitted or empty recovery challenge but rejects malformed codes', () => {
    const password = ' current ';
    expect(recoveryCodeSchema.parse({ password })).toEqual({
      password,
      otpCode: '',
    });
    expect(recoveryCodeSchema.parse({ password, otpCode: '' })).toEqual({
      password,
      otpCode: '',
    });
    for (const otpCode of [null, 123456, ' 123456', '12345']) {
      expect(recoveryCodeSchema.safeParse({ password, otpCode }).success).toBe(
        false,
      );
    }
  });

  it('distinguishes an omitted avatar from clearing the avatar and retains profile error codes', async () => {
    expect(
      profileSchema.parse({ displayName: 'Alice' }).avatarUrl,
    ).toBeUndefined();
    expect(profileSchema.parse({ avatarUrl: '' }).avatarUrl).toBeNull();
    const pipe = schemaPipe(profileSchema);
    await expect(
      pipe.transform(
        { avatarUrl: 'https://example.org/photo', email: 'bad' },
        { type: 'body' },
      ),
    ).rejects.toMatchObject({
      status: 400,
      code: 'INVALID_AVATAR_URL',
      fieldErrors: { avatarUrl: expect.any(String) },
    });
    await expect(
      pipe.transform({ email: 'bad' }, { type: 'body' }),
    ).rejects.toMatchObject({
      status: 400,
      code: 'INVALID_EMAIL',
      fieldErrors: { email: '请输入有效的邮箱地址' },
    });
  });

  it('keeps the activity default of 10 and maximum of 50', () => {
    expect(activitySchema.parse({})).toEqual({ page: 1, pageSize: 10 });
    expect(
      activitySchema.parse({ pageSize: '51', actorIds: ['other'] }),
    ).toEqual({ page: 1, pageSize: 50 });
  });
});

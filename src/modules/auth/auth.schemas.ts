import { z } from 'zod';
import { AppError } from '../../common/app-error.js';
import { ERROR_CODES } from '../../common/error-codes.js';
import { asRecord } from '../../common/request-parsers.js';
import {
  paginationSchema,
  rawText,
  EMAIL_PATTERN,
} from '../../common/request-fields.js';
import { withValidationMessage } from '../../common/schema-validation.pipe.js';

// AI modified: non-form bodies have no credentials. Keep the existing account errors and attempt limits.
function accountForm(body: unknown) {
  return Array.isArray(body) ? {} : asRecord(body);
}

// AI modified: preserve credential bytes and let account services enforce policy and attempt limits.
export const loginSchema = z.preprocess(
  accountForm,
  z.object({
    username: rawText,
    password: rawText,
    remember: z
      .unknown()
      .optional()
      .transform((flag) => flag === true),
    otpCode: z
      .unknown()
      .optional()
      .transform((code) => (typeof code === 'string' ? code : undefined)),
  }),
);
export type LoginInput = z.infer<typeof loginSchema>;

export const recoverAccountSchema = z.preprocess(
  accountForm,
  z.object({
    username: rawText,
    recoveryCode: rawText,
    newPassword: rawText,
  }),
);
export type RecoverAccountInput = z.infer<typeof recoverAccountSchema>;

export const changePasswordSchema = z.preprocess(
  accountForm,
  z.object({
    currentPassword: rawText,
    newPassword: rawText,
  }),
);
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

const currentPassword = rawText.pipe(z.string().min(1, '请输入当前密码'));
const otpMessage = '请输入六位认证器验证码';
const authenticatorCode = rawText.pipe(z.string().regex(/^\d{6}$/, otpMessage));
const securityMessage = '请输入有效的账号安全设置';

// AI modified: reject malformed changes before they can consume an authentication attempt.
export const authenticatorSchema = withValidationMessage(
  z.preprocess(
    accountForm,
    z
      .object({
        password: currentPassword,
        otpCode: authenticatorCode,
        action: z.enum(['enable', 'disable'], {
          error: '请选择绑定或解绑认证器',
        }),
        secret: rawText,
      })
      .superRefine(({ action, secret }, ctx) => {
        if (action === 'enable' && !/^[A-Z2-7]{32}$/.test(secret))
          ctx.addIssue({
            code: 'custom',
            path: ['secret'],
            message: '请输入有效的认证器密钥',
          });
      }),
  ),
  securityMessage,
);
export type AuthenticatorInput = z.infer<typeof authenticatorSchema>;

export const recoveryCodeSchema = withValidationMessage(
  z.preprocess(
    accountForm,
    z.object({
      password: currentPassword,
      otpCode: z
        .string({ error: otpMessage })
        .regex(/^(?:\d{6})?$/, otpMessage)
        .default(''),
    }),
  ),
  securityMessage,
);
export type RecoveryCodeInput = z.infer<typeof recoveryCodeSchema>;

// AI modified: profile validation retains its field-specific public codes and omitted avatar semantics.
const avatarUrl = z
  .unknown()
  .optional()
  .transform((url) => {
    if (url === undefined) return undefined;
    if (url === null || url === '') return null;
    if (
      typeof url === 'string' &&
      /^\/api\/files\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/content$/i.test(
        url.trim(),
      )
    )
      return url.trim();
    const message = '头像地址必须是有效的站内存储文件链接';
    throw new AppError({
      status: 400,
      code: ERROR_CODES.INVALID_AVATAR_URL,
      message,
      fieldErrors: { avatarUrl: message },
    });
  });

const profileEmail = rawText.transform((email) => {
  if (!email) return null;
  if (EMAIL_PATTERN.test(email)) return email;
  const message = '请输入有效的邮箱地址';
  throw new AppError({
    status: 400,
    code: ERROR_CODES.INVALID_EMAIL,
    message,
    fieldErrors: { email: message },
  });
});

export const profileSchema = z.preprocess(
  accountForm,
  z.object({
    displayName: rawText,
    avatarUrl,
    email: profileEmail,
  }),
);
export type ProfileInput = z.infer<typeof profileSchema>;

export const activitySchema = paginationSchema({
  defaultPageSize: 10,
  maxPageSize: 50,
});

import { ERROR_CODES } from '../../common/error-codes.js';
import { AppError } from '../../common/app-error.js';
export const siteDefaults = {
  siteName: 'Gvueter',
  siteEdition: 'Lite',
  siteDescription: '',
  logoUrl: '',
  footerText: '',
  watermarkEnabled: false,
  watermarkText: '',
};
export const securityDefaults = {
  sessionIdleTimeoutMinutes: 480,
  rememberMeDays: 30,
  passwordMinLength: 8,
  maxLoginFailures: 5,
};
export const settingsGroups = ['site', 'security', 'upload'] as const;
export interface SystemSettingsBundle {
  site: typeof siteDefaults;
  security: typeof securityDefaults;
  upload: { maxFileSizeMb: number; allowedMimeTypes: string[] };
}

function invalid(field: string): never {
  throw new AppError({
    status: 400,
    code: ERROR_CODES.VALIDATION_FAILED,
    message: '系统参数无效：' + field,
    fieldErrors: { [field]: '请检查填写范围和格式' },
  });
}
function group(
  input: unknown,
  fields: readonly string[],
  name: string,
): Record<string, unknown> {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some((key) => !fields.includes(key))
  )
    invalid(name);
  return input as Record<string, unknown>;
}
// AI modified: apply only the edited fields to the snapshot read under the settings write lock.
export function applySettingsChanges(
  input: unknown,
  current: SystemSettingsBundle,
) {
  const changes = group(input, settingsGroups, 'settings');
  const editedGroups = settingsGroups.filter((key) =>
    Object.hasOwn(changes, key),
  );
  if (!editedGroups.length) invalid('settings');
  for (const key of editedGroups) {
    const fields = group(changes[key], Object.keys(current[key]), key);
    if (!Object.keys(fields).length) invalid(key);
    Object.assign(current[key], fields);
  }
  return editedGroups;
}
function integer(input: unknown, min: number, max: number, field: string) {
  if (
    typeof input !== 'number' ||
    !Number.isInteger(input) ||
    input < min ||
    input > max
  )
    invalid(field);
  return input;
}
function label(input: unknown, max: number, field: string) {
  // AI modified: validate the original single-line label before trimming or storing it in jsonb.
  if (typeof input !== 'string' || input.trim().length > max) invalid(field);
  for (const character of input) {
    const code = character.charCodeAt(0);
    if (code < 32 || code === 127) invalid(field);
  }
  return input.trim();
}
export function validateSettings(
  input: unknown,
  defaults: SystemSettingsBundle,
): SystemSettingsBundle {
  const groups = group(input, settingsGroups, 'settings');
  const site = group(groups.site, Object.keys(siteDefaults), 'site');
  const security = group(
    groups.security,
    Object.keys(securityDefaults),
    'security',
  );
  const upload = group(groups.upload, Object.keys(defaults.upload), 'upload');
  const siteName = label(site.siteName, 64, 'siteName');
  if (!siteName) invalid('siteName');
  // AI modified: small bitmap logos may be shown on the public login page before a session exists.
  const logoUrl = label(site.logoUrl, 44_000, 'logoUrl');
  const bitmap =
    /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(logoUrl);
  if (bitmap) {
    const bytes = Buffer.from(bitmap[2]!, 'base64');
    const matches =
      bitmap[1] === 'png'
        ? bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))
        : bitmap[1] === 'jpeg'
          ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
          : bytes.toString('ascii', 0, 4) === 'RIFF' &&
            bytes.toString('ascii', 8, 12) === 'WEBP';
    if (
      !matches ||
      bytes.length > 32768 ||
      bytes.toString('base64') !== bitmap[2]
    )
      invalid('logoUrl');
  } else if (logoUrl.length > 512) invalid('logoUrl');
  if (
    (!bitmap &&
      logoUrl &&
      !(/^\/(?!\/)/.test(logoUrl) || /^https:\/\//i.test(logoUrl))) ||
    /[\\\s]/.test(logoUrl)
  )
    invalid('logoUrl');
  const watermarkEnabled =
    site.watermarkEnabled === undefined
      ? defaults.site.watermarkEnabled
      : site.watermarkEnabled;
  if (typeof watermarkEnabled !== 'boolean') invalid('watermarkEnabled');
  const watermarkText = label(
    site.watermarkText === undefined
      ? defaults.site.watermarkText
      : site.watermarkText,
    64,
    'watermarkText',
  );
  const maxFileSizeMb = upload.maxFileSizeMb;
  if (
    typeof maxFileSizeMb !== 'number' ||
    !Number.isFinite(maxFileSizeMb) ||
    maxFileSizeMb < 1 ||
    maxFileSizeMb > defaults.upload.maxFileSizeMb
  )
    invalid('maxFileSizeMb');
  const mimeTypes = upload.allowedMimeTypes;
  if (
    !Array.isArray(mimeTypes) ||
    !mimeTypes.length ||
    !mimeTypes.every(
      (mime: unknown) =>
        typeof mime === 'string' &&
        defaults.upload.allowedMimeTypes.includes(mime),
    )
  )
    invalid('allowedMimeTypes');
  return {
    site: {
      siteName,
      watermarkEnabled,
      watermarkText,
      siteEdition: label(site.siteEdition, 24, 'siteEdition'),
      siteDescription: label(site.siteDescription, 240, 'siteDescription'),
      logoUrl,
      footerText: label(site.footerText, 160, 'footerText'),
    },
    security: {
      sessionIdleTimeoutMinutes: integer(
        security.sessionIdleTimeoutMinutes,
        5,
        1440,
        'sessionIdleTimeoutMinutes',
      ),
      rememberMeDays: integer(security.rememberMeDays, 1, 90, 'rememberMeDays'),
      passwordMinLength: integer(
        security.passwordMinLength,
        8,
        64,
        'passwordMinLength',
      ),
      maxLoginFailures: integer(
        security.maxLoginFailures,
        1,
        50,
        'maxLoginFailures',
      ),
    },
    upload: {
      maxFileSizeMb,
      allowedMimeTypes: [...new Set<string>(mimeTypes)],
    },
  };
}

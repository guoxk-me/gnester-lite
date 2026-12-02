import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';
export const REQUIRED_PERMISSION_KEY = 'requiredPermission';
export const SUPER_ADMIN_ONLY_KEY = 'superAdminOnly';
export const ALLOW_MUST_CHANGE_PASSWORD_KEY = 'allowMustChangePassword';
export const AUTH_CONTEXT_MODE_KEY = 'authContextMode';
export type AuthContextMode = 'optional' | 'skip';

// Background polling must authenticate without extending the user's idle deadline.
export const SKIP_SESSION_ACTIVITY_KEY = 'skipSessionActivity';
export const SkipSessionActivity = () =>
  SetMetadata(SKIP_SESSION_ACTIVITY_KEY, true);

export interface PermissionRequirement {
  readonly action: string;
  readonly subject: string;
}

export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
export const RequirePermission = (action: string, subject: string) =>
  SetMetadata(REQUIRED_PERMISSION_KEY, { action, subject });
export const SuperAdminOnly = () => SetMetadata(SUPER_ADMIN_ONLY_KEY, true);
export const AllowMustChangePassword = () =>
  SetMetadata(ALLOW_MUST_CHANGE_PASSWORD_KEY, true);
export const SkipAuthContext = () => SetMetadata(AUTH_CONTEXT_MODE_KEY, 'skip');
// AI modified: native resource navigation omits the header, while JavaScript file requests may assert their session.
export const OptionalAuthContext = () =>
  SetMetadata(AUTH_CONTEXT_MODE_KEY, 'optional');

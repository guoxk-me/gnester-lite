import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';
export const REQUIRED_PERMISSION_KEY = 'requiredPermission';
export const SUPER_ADMIN_ONLY_KEY = 'superAdminOnly';
export const ALLOW_MUST_CHANGE_PASSWORD_KEY = 'allowMustChangePassword';
export const SKIP_AUTH_CONTEXT_KEY = 'skipAuthContext';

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
export const SkipAuthContext = () => SetMetadata(SKIP_AUTH_CONTEXT_KEY, true);

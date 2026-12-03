import { Reflector } from '@nestjs/core';

export type AuthContextMode = 'optional' | 'skip';

export interface PermissionRequirement {
  readonly action: string;
  readonly subject: string;
}

// Type-safe NestJS metadata decorators with stable keys for compatibility with @SetMetadata().
export const PublicMeta = Reflector.createDecorator<boolean>({
  key: 'isPublic',
});
export const RequiredPermissionMeta =
  Reflector.createDecorator<PermissionRequirement>({
    key: 'requiredPermission',
  });
export const SuperAdminOnlyMeta = Reflector.createDecorator<boolean>({
  key: 'superAdminOnly',
});
export const AllowMustChangePasswordMeta = Reflector.createDecorator<boolean>({
  key: 'allowMustChangePassword',
});
export const AuthContextModeMeta = Reflector.createDecorator<AuthContextMode>({
  key: 'authContextMode',
});
// Background polling must authenticate without extending the user's idle deadline.
export const SkipSessionActivityMeta = Reflector.createDecorator<boolean>({
  key: 'skipSessionActivity',
});

export const Public = () => PublicMeta(true);
export const RequirePermission = (action: string, subject: string) =>
  RequiredPermissionMeta({ action, subject });
export const SuperAdminOnly = () => SuperAdminOnlyMeta(true);
export const AllowMustChangePassword = () => AllowMustChangePasswordMeta(true);
export const SkipAuthContext = () => AuthContextModeMeta('skip');
// AI modified: native resource navigation omits the header, while JavaScript file requests may assert their session.
export const OptionalAuthContext = () => AuthContextModeMeta('optional');
export const SkipSessionActivity = () => SkipSessionActivityMeta(true);

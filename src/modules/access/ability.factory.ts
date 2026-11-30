import { AbilityBuilder, createMongoAbility } from '@casl/ability';
import {
  APP_ACTIONS,
  APP_SUBJECTS,
  SUPER_ADMIN_ROLE_CODE,
  type AppAbility,
  type AppAction,
  type AppSubject,
  type PermissionGrant,
} from './access.types.js';

const ACTION_SET = new Set<string>(APP_ACTIONS);
const SUBJECT_SET = new Set<string>(APP_SUBJECTS);

export function createAppAbility(input: {
  readonly isSuperAdmin: boolean;
  readonly permissions: readonly PermissionGrant[];
}): AppAbility {
  const { can, build } = new AbilityBuilder<AppAbility>(createMongoAbility);
  if (input.isSuperAdmin) {
    can('manage', 'all');
  } else {
    for (const grant of input.permissions) {
      if (ACTION_SET.has(grant.action) && SUBJECT_SET.has(grant.subject)) {
        can(grant.action as AppAction, grant.subject as AppSubject);
      }
    }
  }
  return build();
}

export function isSuperAdminGrant(role: {
  readonly isSystem: boolean;
  readonly code: string;
}): boolean {
  return role.isSystem && role.code === SUPER_ADMIN_ROLE_CODE;
}

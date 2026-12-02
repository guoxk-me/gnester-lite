import type { Request } from 'express';
import type {
  AppAbility,
  PermissionGrant,
  RoleRecord,
} from '../access/access.types.js';
import type {
  SessionRecord,
  SessionSummary,
} from '../sessions/sessions.types.js';
import type { UserRecord } from '../users/users.types.js';

export interface AuthenticatedPrincipal {
  readonly session: SessionRecord;
  readonly user: UserRecord;
  readonly role: RoleRecord;
  readonly isSuperAdmin: boolean;
}

export interface AuthenticatedRequest extends Request {
  principal?: AuthenticatedPrincipal;
  ability?: AppAbility;
}

export interface SessionResponsePayload {
  readonly authContext: string;
  readonly expiresAt: number;
  readonly mustChangePassword: boolean;
  readonly user: {
    readonly id: string;
    readonly username: string;
    readonly displayName: string;
    readonly email: string | null;
    readonly avatarUrl: string | null;
    readonly departmentId: string | null;
    readonly departmentName: string | null;
    readonly roleId: string;
    readonly roleCode: string;
    readonly roleName: string;
    readonly isSuperAdmin: boolean;
    readonly dataScope: RoleRecord['dataScope'];
    readonly customDeptIds: readonly string[];
    readonly permissions: readonly PermissionGrant[];
  };
}

export interface AdminUserListItem extends UserRecord {
  readonly roleCode: string;
  readonly roleName: string;
  readonly isSuperAdmin: boolean;
  readonly departmentName: string | null;
}

export interface CreateAdminUserResult {
  readonly user: AdminUserListItem;
  readonly temporaryPassword: string;
}

export interface ResetPasswordResult {
  readonly userId: string;
  readonly temporaryPassword: string;
  readonly tempPasswordExpiresAt: string;
}

export interface InitAdminResult {
  readonly created: boolean;
  readonly username: string;
  readonly temporaryPassword?: string;
}

export interface AdminSessionListItem extends SessionSummary {
  readonly userId: string;
  readonly username: string;
  readonly displayName: string;
  readonly roleName: string;
  readonly isSuperAdmin: boolean;
}

export interface AdminSessionListQuery {
  readonly keyword?: string;
  readonly page: number;
  readonly pageSize: number;
}

export interface AdminSessionListResult {
  readonly records: readonly AdminSessionListItem[];
  readonly total: number;
}

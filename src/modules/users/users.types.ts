import type { Page, Pagination } from '../../common/pagination.js';
export interface UserRecord {
  readonly id: string;
  readonly username: string;
  readonly displayName: string;
  readonly email: string | null;
  readonly avatarUrl: string | null;
  readonly roleId: string;
  readonly departmentId: string | null;
  readonly enabled: boolean;
  readonly mustChangePassword: boolean;
  readonly tempPasswordExpiresAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface UserAuthRecord extends UserRecord {
  readonly passwordHash: string;
}

export interface UserListQuery extends Pagination {
  readonly userIds?: readonly string[];
  readonly keyword?: string;
  readonly enabledOnly?: boolean;
  readonly roleId?: string;
  readonly departmentIds?: readonly string[];
  readonly unassignedOnly?: boolean;
}

export type UserListResult = Page<UserRecord>;

export interface CreateUserInput {
  readonly username: string;
  readonly displayName: string;
  readonly email: string | null;
  readonly avatarUrl?: string | null;
  readonly roleId: string;
  readonly departmentId?: string | null;
  readonly enabled: boolean;
  readonly passwordHash: string;
  readonly mustChangePassword: boolean;
  readonly tempPasswordExpiresAt: Date | null;
}

export interface UpdateUserInput {
  readonly displayName: string;
  readonly email: string | null;
  readonly avatarUrl?: string | null;
  readonly roleId: string;
  readonly departmentId?: string | null;
  readonly enabled: boolean;
}

export interface UpdatePasswordInput {
  readonly passwordHash: string;
  readonly mustChangePassword: boolean;
  readonly tempPasswordExpiresAt: Date | null;
}

export interface UpdateSelfProfileInput {
  readonly displayName: string;
  readonly email: string | null;
  readonly avatarUrl?: string | null;
}

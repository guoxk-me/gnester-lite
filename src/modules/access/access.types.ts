export const SUPER_ADMIN_ROLE_CODE = 'super_admin';

export interface PermissionGrant {
  readonly action: string;
  readonly subject: string;
}

export interface PermissionCatalogItem extends PermissionGrant {
  readonly key: string;
  readonly label: string;
  readonly group: string;
}

// AI modified: Q54 forbids exposing User/Role admin permissions in the selectable custom-role catalog.
export const PERMISSION_CATALOG: readonly PermissionCatalogItem[] = [
  {
    key: 'read:Components',
    action: 'read',
    subject: 'Components',
    label: '访问组件中心',
    group: '组件中心',
  },
];

export const ALLOWED_CUSTOM_PERMISSION_KEYS = new Set(
  PERMISSION_CATALOG.map((item) => item.key),
);

export interface RoleRecord {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly description: string;
  readonly isSystem: boolean;
  readonly permissions: readonly PermissionGrant[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface RoleListQuery {
  readonly keyword?: string;
  readonly page: number;
  readonly pageSize: number;
}

export interface RoleListResult {
  readonly records: readonly RoleRecord[];
  readonly total: number;
}

export interface CreateRoleInput {
  readonly code: string;
  readonly name: string;
  readonly description: string;
  readonly permissions: readonly PermissionGrant[];
}

export interface UpdateRoleInput {
  readonly name: string;
  readonly description: string;
  readonly permissions: readonly PermissionGrant[];
}

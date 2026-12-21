import type { Page, Pagination } from '../../common/pagination.js';
import type { MongoAbility } from '@casl/ability';

export const SUPER_ADMIN_ROLE_CODE = 'super_admin';

export const APP_ACTIONS = [
  'manage',
  'read',
  'create',
  'update',
  'delete',
] as const;

export type AppAction = (typeof APP_ACTIONS)[number];

export const APP_SUBJECTS = [
  'all',
  'Ai',
  'Components',
  'User',
  'Role',
  'Session',
  'AuditLog',
  'Dict',
  'Announcement',
  'File',
  'Department',
  'Setting',
] as const;

export type AppSubject = (typeof APP_SUBJECTS)[number];

export type AppAbility = MongoAbility<[AppAction, AppSubject]>;

export interface PermissionGrant {
  readonly action: string;
  readonly subject: string;
}

export interface PermissionCatalogItem extends PermissionGrant {
  readonly key: string;
  readonly label: string;
  readonly group: string;
}

// User / Role / global Session remain @SuperAdminOnly(); operational modules are grantable via CASL.
export const PERMISSION_CATALOG: readonly PermissionCatalogItem[] = [
  {
    key: 'read:Ai',
    action: 'read',
    subject: 'Ai',
    label: '使用 AI 助手',
    group: 'AI 助手',
  },
  {
    key: 'read:Components',
    action: 'read',
    subject: 'Components',
    label: '访问组件中心',
    group: '组件中心',
  },
  {
    key: 'read:Department',
    action: 'read',
    subject: 'Department',
    label: '查看组织架构',
    group: '组织架构',
  },
  {
    key: 'manage:Department',
    action: 'manage',
    subject: 'Department',
    label: '管理组织架构',
    group: '组织架构',
  },
  {
    key: 'manage:Dict',
    action: 'manage',
    subject: 'Dict',
    label: '管理数据字典',
    group: '系统运维',
  },
  {
    key: 'manage:Announcement',
    action: 'manage',
    subject: 'Announcement',
    label: '管理站内公告',
    group: '系统运维',
  },
  {
    key: 'manage:Setting',
    action: 'manage',
    subject: 'Setting',
    label: '管理系统参数',
    group: '系统运维',
  },
  {
    key: 'manage:File',
    action: 'manage',
    subject: 'File',
    label: '管理文件存储',
    group: '系统运维',
  },
  {
    key: 'read:AuditLog',
    action: 'read',
    subject: 'AuditLog',
    label: '查看审计日志',
    group: '系统运维',
  },
];

export const ALLOWED_CUSTOM_PERMISSION_KEYS = new Set(
  PERMISSION_CATALOG.map((item) => item.key),
);

export const DATA_SCOPES = [
  'all',
  'dept_and_sub',
  'dept',
  'self',
  'custom',
] as const;
export type DataScope = (typeof DATA_SCOPES)[number];
export interface RoleRecord {
  readonly dataScope: DataScope;
  readonly customDeptIds: readonly string[];
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly description: string;
  readonly isSystem: boolean;
  readonly permissions: readonly PermissionGrant[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface RoleListQuery extends Pagination {
  readonly keyword?: string;
}

export type RoleListResult = Page<RoleRecord>;

export interface CreateRoleInput {
  readonly dataScope?: DataScope;
  readonly customDeptIds?: readonly string[];
  readonly code: string;
  readonly name: string;
  readonly description: string;
  readonly permissions: readonly PermissionGrant[];
}

export interface UpdateRoleInput {
  readonly dataScope?: DataScope;
  readonly customDeptIds?: readonly string[];
  readonly name: string;
  readonly description?: string;
  readonly permissions?: readonly PermissionGrant[];
}

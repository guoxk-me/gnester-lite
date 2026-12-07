export const AUDIT_ACTIONS = [
  'admin.job_updated',
  'admin.job_triggered',
  'auth.login',
  'auth.unlock_screen',
  'auth.security_verification',
  'audit.exported',
  'admin.login_unlocked',
  'settings.update',
  'users.batch_import',
  'dicts.batch_import',
  'auth.logout',
  'auth.password_changed',
  'auth.factors_updated',
  'auth.password_recovered',
  'auth.profile_updated',
  'admin.user_created',
  'admin.user_updated',
  'admin.user_deleted',
  'admin.password_reset',
  'admin.role_created',
  'admin.role_updated',
  'admin.role_deleted',
  'admin.session_revoked',
  'admin.dict_type_created',
  'admin.dict_type_updated',
  'admin.dict_type_deleted',
  'admin.dict_item_created',
  'admin.dict_item_updated',
  'admin.dict_item_deleted',
  'admin.announcement_published',
  'admin.announcement_deleted',
  'admin.file_deleted',
  'admin.department_created',
  'admin.department_updated',
  'admin.department_deleted',
  'admin.department_members_transferred',
  'admin.department_reordered',
] as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[number];
export type AuditStatus = 'success' | 'failure';

export interface AuditLogRecord {
  readonly id: string;
  readonly actorUserId: string | null;
  readonly actorUsername: string;
  readonly actorDisplayName: string;
  readonly action: AuditAction;
  readonly targetType: string;
  readonly targetId: string | null;
  readonly targetLabel: string;
  readonly status: AuditStatus;
  readonly ipAddress: string;
  readonly userAgent: string;
  readonly detail: Record<string, unknown>;
  readonly createdAt: string;
}

export interface RecordAuditLogInput {
  readonly actorUserId?: string | null;
  readonly actorUsername: string;
  readonly actorDisplayName?: string;
  readonly action: AuditAction;
  readonly targetType: string;
  readonly targetId?: string | null;
  readonly targetLabel?: string;
  readonly status: AuditStatus;
  readonly ipAddress?: string;
  readonly userAgent?: string;
  readonly detail?: Record<string, unknown>;
}

export interface AuditLogListQuery {
  readonly actorIds?: readonly string[];
  readonly reason?: string;
  readonly ipAddress?: string;
  readonly actorUserId?: string;
  readonly keyword?: string;
  readonly actions?: readonly AuditAction[];
  readonly action?: string;
  readonly status?: AuditStatus;
  readonly dateFrom?: string;
  readonly dateTo?: string;
  readonly page: number;
  readonly pageSize: number;
}

export interface AuditLogListResult {
  readonly records: readonly AuditLogRecord[];
  readonly total: number;
}

export const jobCodes = [
  'cleanup_expired_sessions',
  'cleanup_completed_writes',
  'cleanup_old_audit_logs',
  'cleanup_job_runs',
] as const;
export type JobCode = (typeof jobCodes)[number];
export const runStatuses = [
  'running',
  'success',
  'failure',
  'skipped',
] as const;
export type RunStatus = (typeof runStatuses)[number];
export interface JobActor {
  id: string;
  username: string;
  displayName: string;
  ipAddress: string;
  userAgent: string;
}
export interface RunFilters {
  page: number;
  pageSize: number;
  status?: RunStatus;
  triggerType?: 'manual' | 'schedule';
}

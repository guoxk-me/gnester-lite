import type { DataSource } from 'typeorm';

export interface RetentionPolicy {
  readonly sessionsDays: number;
  readonly writesDays: number;
  readonly auditDays: number;
  readonly dryRun: boolean;
}
const predicates = {
  sessions: 'LEAST(idle_expires_at, absolute_expires_at, revoked_at) < $1',
  // AI modified: keep receipts that a disconnected client still needs to finish a confirmed step.
  completed_writes: `created_at < $1 AND NOT EXISTS (
    SELECT 1 FROM ai_run_steps s JOIN ai_runs r ON r.id=s.run_id
    WHERE s.operation_id=completed_writes.operation_id AND r.account_id=completed_writes.account_id
    AND s.finished_at IS NULL AND r.finished_at IS NULL
  )`,
  audit_logs: 'created_at < $1',
  scheduled_job_runs: "finished_at < $1 AND status <> 'running'",
} as const;
// AI modified: the CLI and scheduler use the same allowlisted predicates and batch boundaries.
export async function cleanTableBefore(
  db: Pick<DataSource, 'query'>,
  table: keyof typeof predicates,
  cutoff: Date,
  dryRun = false,
  beforeBatch?: () => Promise<void>,
) {
  const predicate = predicates[table];
  if (dryRun) {
    const [row] = await db.query<{ count: string }[]>(
      'SELECT count(*) AS count FROM ' + table + ' WHERE ' + predicate,
      [cutoff],
    );
    return Number(row!.count);
  }
  let total = 0;
  for (;;) {
    await beforeBatch?.();
    const [batch] = await db.query<{ count: string }[]>(
      `WITH expired AS (SELECT ctid FROM ${table} WHERE ${predicate} LIMIT 1000 FOR UPDATE SKIP LOCKED),
 removed AS (DELETE FROM ${table} t USING expired WHERE t.ctid=expired.ctid RETURNING 1) SELECT count(*) AS count FROM removed`,
      [cutoff],
    );
    const removed = Number(batch!.count);
    total += removed;
    if (removed < 1000) return total;
  }
}
export async function cleanExpiredRecords(
  db: DataSource,
  policy: RetentionPolicy,
) {
  const cutoff = Date.now();
  const clean = (table: keyof typeof predicates, days: number) =>
    cleanTableBefore(
      db,
      table,
      new Date(cutoff - days * 86400000),
      policy.dryRun,
    );
  return {
    dryRun: policy.dryRun,
    sessions: await clean('sessions', policy.sessionsDays),
    completed_writes: await clean('completed_writes', policy.writesDays),
    audit_logs:
      policy.auditDays === 0 ? 0 : await clean('audit_logs', policy.auditDays),
  };
}

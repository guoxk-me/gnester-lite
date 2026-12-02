import type { DataSource } from 'typeorm';

export interface RetentionPolicy {
  readonly sessionsDays: number;
  readonly writesDays: number;
  readonly auditDays: number;
  readonly dryRun: boolean;
}

export async function cleanExpiredRecords(
  database: DataSource,
  policy: RetentionPolicy,
) {
  const totals = { sessions: 0, completed_writes: 0, audit_logs: 0 };
  const cutoffTime = Date.now();
  const retention = [
    {
      table: 'sessions',
      age: 'LEAST(idle_expires_at, absolute_expires_at, revoked_at)',
      days: policy.sessionsDays,
    },
    { table: 'completed_writes', age: 'created_at', days: policy.writesDays },
    { table: 'audit_logs', age: 'created_at', days: policy.auditDays },
  ] as const;
  for (const { table, age, days } of retention) {
    if (table === 'audit_logs' && days === 0) continue;
    const cutoff = new Date(cutoffTime - days * 86400000);
    // AI modified: preview and deletion share one cutoff; independent batches bound locks and allow safe retries.
    const predicate = age + ' < $1';
    if (policy.dryRun) {
      const [matches] = await database.query<{ count: string }[]>(
        'SELECT count(*) AS count FROM ' + table + ' WHERE ' + predicate,
        [cutoff],
      );
      totals[table] = Number(matches!.count);
      continue;
    }
    let removed;
    do {
      const [batch] = await database.query<{ count: string }[]>(
        `WITH expired AS (
           SELECT ctid FROM ${table} WHERE ${predicate} LIMIT 1000 FOR UPDATE SKIP LOCKED
         ), removed AS (
           DELETE FROM ${table} t USING expired WHERE t.ctid = expired.ctid RETURNING 1
         ) SELECT count(*) AS count FROM removed`,
        [cutoff],
      );
      removed = Number(batch!.count);
      totals[table] += removed;
    } while (removed === 1000);
  }
  return { dryRun: policy.dryRun, ...totals };
}

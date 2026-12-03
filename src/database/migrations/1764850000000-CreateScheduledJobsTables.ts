import type { MigrationInterface, QueryRunner } from 'typeorm';
export class CreateScheduledJobsTables1764850000000
  implements MigrationInterface
{
  async up(runner: QueryRunner) {
    await runner.query(`CREATE TABLE scheduled_jobs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
code text NOT NULL UNIQUE,
name text NOT NULL,
description text NOT NULL,
cron_expression text NOT NULL,
enabled boolean NOT NULL,
payload jsonb NOT NULL,
timeout_ms integer NOT NULL,
next_run_at timestamptz,
last_run_at timestamptz,
last_status text,
last_duration_ms integer,
last_summary text,
created_at timestamptz NOT NULL DEFAULT now(),
updated_at timestamptz NOT NULL DEFAULT now())`);
    await runner.query(`CREATE TABLE scheduled_job_runs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
job_id uuid NOT NULL REFERENCES scheduled_jobs(id) ON DELETE CASCADE,
job_code text NOT NULL,
trigger_type text NOT NULL,
triggered_by_user_id uuid,
triggered_by_username text,
status text NOT NULL,
started_at timestamptz NOT NULL,
finished_at timestamptz,
duration_ms integer,
result_json jsonb,
error_message text,
created_at timestamptz NOT NULL DEFAULT now())`);
    await runner.query(
      'CREATE INDEX jobs_runs_by_job ON scheduled_job_runs(job_id, started_at DESC, id DESC)',
    );
    await runner.query(
      'CREATE INDEX jobs_runs_by_time ON scheduled_job_runs(started_at)',
    );
    // AI modified: seed the next future UTC slot independently of the database session timezone.
    const jobs = [
      ['cleanup_expired_sessions', '清理过期会话', 0, 7, true],
      ['cleanup_completed_writes', '清理写入回执', 15, 7, true],
      ['cleanup_old_audit_logs', '清理审计日志', 30, 90, false],
      ['cleanup_job_runs', '清理任务记录', 45, 30, true],
    ] as const;
    for (const [code, name, minute, days, enabled] of jobs) {
      await runner.query(
        `WITH slot AS (SELECT ((date_trunc('day',now() AT TIME ZONE 'UTC') + interval '3 hours' + make_interval(mins=>$4)) AT TIME ZONE 'UTC') AS at)
 INSERT INTO scheduled_jobs(code,name,description,cron_expression,enabled,payload,timeout_ms,next_run_at)
 SELECT $1,$2,'',$3,$5,jsonb_build_object('retentionDays',$6::int),30000,CASE WHEN $5 THEN CASE WHEN at>now() THEN at ELSE at+interval '24 hours' END END FROM slot ON CONFLICT(code) DO NOTHING`,
        [code, name, minute + ' 3 * * *', minute, enabled, days],
      );
    }
  }
  async down(runner: QueryRunner) {
    await runner.query('DROP TABLE scheduled_job_runs');
    await runner.query('DROP TABLE scheduled_jobs');
  }
}

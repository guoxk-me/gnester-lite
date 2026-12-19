import { Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  DataSource,
  type EntityManager,
  LessThanOrEqual,
  type Repository,
} from 'typeorm';
import { AppError } from '../../common/app-error.js';
import { ERROR_CODES } from '../../common/error-codes.js';
import { isPostgresError } from '../../common/postgres-error.js';
import { cleanTableBefore } from '../../common/maintenance.js';
import { asRecord, FieldValidator } from '../../common/request-parsers.js';
import { getNextCronDate } from './cron.js';
import { ScheduledJobEntity } from './scheduled-job.entity.js';
import { ScheduledJobRunEntity } from './scheduled-job-run.entity.js';
import type { JobActor, JobCode, RunFilters } from './jobs.types.js';

const cleanupTables = {
  cleanup_expired_sessions: 'sessions',
  cleanup_completed_writes: 'completed_writes',
  cleanup_old_audit_logs: 'audit_logs',
  cleanup_job_runs: 'scheduled_job_runs',
} as const satisfies Record<JobCode, string>;
type AuditJob = (
  manager: EntityManager,
  job: ScheduledJobEntity,
  detail: Record<string, unknown>,
) => Promise<void>;

@Injectable()
export class JobsService {
  constructor(
    @InjectRepository(ScheduledJobEntity)
    private readonly jobs: Repository<ScheduledJobEntity>,
    @InjectRepository(ScheduledJobRunEntity)
    private readonly runs: Repository<ScheduledJobRunEntity>,
    @Inject(DataSource) private readonly database: DataSource,
  ) {}
  listJobs() {
    return this.jobs.find({
      order: { code: 'ASC' },
    });
  }
  findDueJobs() {
    return this.jobs.find({
      where: { enabled: true, nextRunAt: LessThanOrEqual(new Date()) },
      order: { nextRunAt: 'ASC' },
    });
  }
  // AI modified: only the transaction that updates or claims a job may request its row lock.
  private async findJob(id: string, manager?: EntityManager) {
    const job = manager
      ? await manager.findOne(ScheduledJobEntity, {
          where: { id },
          lock: { mode: 'pessimistic_write' },
        })
      : await this.jobs.findOneBy({ id });
    if (!job)
      throw new AppError({
        status: 404,
        code: ERROR_CODES.JOB_NOT_FOUND,
        message: '任务不存在',
      });
    return job;
  }
  async listRuns(id: string, filters: RunFilters) {
    await this.findJob(id);
    const [records, total] = await this.runs.findAndCount({
      where: {
        jobId: id,
        ...(filters.status ? { status: filters.status } : {}),
        ...(filters.triggerType ? { triggerType: filters.triggerType } : {}),
      },
      order: { startedAt: 'DESC', id: 'DESC' },
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
    });
    return { records, total };
  }
  updateJob(id: string, input: unknown, audit: AuditJob) {
    return this.database.transaction(async (manager) => {
      const job = await this.findJob(id, manager);
      const body = asRecord(input);
      const fields = new FieldValidator();
      if (
        !Object.keys(body).length ||
        Object.keys(body).some(
          (key) =>
            ![
              'cronExpression',
              'enabled',
              'description',
              'timeoutMs',
              'payload',
            ].includes(key),
        )
      )
        fields.errors.body = 'Invalid job patch';
      if (body.enabled !== undefined) {
        if (typeof body.enabled !== 'boolean')
          fields.errors.enabled = 'Expected boolean';
        else job.enabled = body.enabled;
      }
      if (body.description !== undefined) {
        if (
          typeof body.description !== 'string' ||
          body.description.length > 500
        )
          fields.errors.description = 'Maximum 500 characters';
        else job.description = body.description.trim();
      }
      if (body.timeoutMs !== undefined) {
        const ms = body.timeoutMs;
        if (
          typeof ms !== 'number' ||
          !Number.isInteger(ms) ||
          ms < 1000 ||
          ms > 300000
        )
          fields.errors.timeoutMs = '1000–300000 ms';
        else job.timeoutMs = ms;
      }
      if (body.payload !== undefined) {
        const payload = asRecord(body.payload),
          days = payload.retentionDays;
        const min =
            job.code === 'cleanup_old_audit_logs' ||
            job.code === 'cleanup_job_runs'
              ? 7
              : 1,
          max = job.code === 'cleanup_job_runs' ? 365 : 365000;
        if (
          Object.keys(payload).length !== 1 ||
          typeof days !== 'number' ||
          !Number.isInteger(days) ||
          days < min ||
          days > max
        )
          fields.errors.retentionDays = min + '–' + max;
        else job.payload = { retentionDays: days };
      }
      fields.assertValid('任务配置无效');
      if (body.cronExpression !== undefined || body.enabled !== undefined) {
        const cron =
          body.cronExpression === undefined
            ? job.cronExpression
            : body.cronExpression;
        try {
          if (typeof cron !== 'string') throw Error();
          const next = getNextCronDate(cron);
          job.cronExpression = cron.trim();
          job.nextRunAt = job.enabled ? next : null;
        } catch {
          throw new AppError({
            status: 400,
            code: ERROR_CODES.INVALID_CRON_EXPRESSION,
            message: 'UTC Cron 表达式无效',
            fieldErrors: { cronExpression: 'Invalid UTC cron expression' },
          });
        }
      }
      await manager.save(job);
      await audit(manager, job, {
        enabled: job.enabled,
        cronExpression: job.cronExpression,
        retentionDays: job.payload.retentionDays,
        timeoutMs: job.timeoutMs,
      });
      return job;
    });
  }
  async execute(
    id: string,
    due: Date | null,
    actor?: JobActor,
    audit?: AuditJob,
  ) {
    // TypeORM 1.1 QueryRunner implements AsyncDisposable to guarantee pool release.
    await using runner = this.database.createQueryRunner();
    await runner.connect();
    let locked = false;
    try {
      const [claim] = await runner.manager.query<{ locked: boolean }[]>(
        'SELECT pg_try_advisory_lock(176485,hashtext($1)) AS locked',
        [id],
      );
      locked = claim!.locked;
      if (!locked) {
        if (due) return null;
        throw new AppError({
          status: 409,
          code: ERROR_CODES.JOB_ALREADY_RUNNING,
          message: '任务正在执行',
        });
      }
      const claimed = await runner.manager.transaction(async (manager) => {
        const job = await this.findJob(id, manager);
        if (
          due &&
          (!job.enabled ||
            job.nextRunAt?.getTime() !== due.getTime() ||
            due.getTime() > Date.now())
        )
          return null;
        const startedAt = new Date();
        // AI modified: the session lock proves a previous worker can no longer execute its SQL.
        await manager
          .createQueryBuilder()
          .update(ScheduledJobRunEntity)
          .set({
            status: 'failure',
            finishedAt: startedAt,
            durationMs: () =>
              `GREATEST(0,LEAST(2147483647,EXTRACT(EPOCH FROM (now()-started_at))*1000))::int`,
            errorMessage: 'INTERRUPTED',
          })
          .where('job_id=:id AND status=:status', { id, status: 'running' })
          .execute();
        const run = await manager.save(
          manager.create(ScheduledJobRunEntity, {
            jobId: id,
            jobCode: job.code,
            triggerType: due ? 'schedule' : 'manual',
            triggeredByUserId: actor?.id ?? null,
            triggeredByUsername: actor?.username ?? null,
            status: 'running',
            startedAt,
          }),
        );
        job.lastRunAt = startedAt;
        job.lastStatus = 'running';
        job.lastSummary = null;
        job.lastDurationMs = null;
        if (due) job.nextRunAt = getNextCronDate(job.cronExpression, startedAt);
        await manager.save(job);
        await audit?.(manager, job, { runId: run.id });
        return { job, run };
      });
      if (!claimed) return null;
      const { job, run } = claimed;
      const deadline = run.startedAt.getTime() + job.timeoutMs;
      try {
        const table = cleanupTables[job.code];
        if (!table) throw Error('Unknown maintenance task');
        const cutoff = new Date(
          run.startedAt.getTime() - job.payload.retentionDays * 86400000,
        );
        // AI modified: PostgreSQL cancels the actual statement before the worker releases its lock.
        const removed = await cleanTableBefore(
          runner.manager,
          table,
          cutoff,
          false,
          async () => {
            const remaining = deadline - Date.now();
            if (remaining <= 0) throw Error('DEADLINE');
            await runner.query(
              "SELECT set_config('statement_timeout',$1,false)",
              [String(remaining)],
            );
          },
        );
        run.status = 'success';
        run.resultJson = { removed };
      } catch (error) {
        run.status = 'failure';
        run.errorMessage =
          Date.now() >= deadline ||
          isPostgresError(error, 'queryCanceled') ||
          (error instanceof Error && error.message === 'DEADLINE')
            ? 'TIMEOUT'
            : 'CLEANUP_FAILED';
      } finally {
        await runner.query('RESET statement_timeout');
      }
      run.finishedAt = new Date();
      run.durationMs = run.finishedAt.getTime() - run.startedAt.getTime();
      await runner.manager.transaction(async (manager) => {
        await manager.save(run);
        await manager.update(ScheduledJobEntity, id, {
          lastStatus: run.status,
          lastDurationMs: run.durationMs,
          lastSummary: run.errorMessage ?? String(run.resultJson?.removed ?? 0),
        });
      });
      return run;
    } finally {
      if (locked)
        await runner.query('SELECT pg_advisory_unlock(176485,hashtext($1))', [
          id,
        ]);
    }
  }
}

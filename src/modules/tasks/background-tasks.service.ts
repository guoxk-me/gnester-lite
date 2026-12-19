import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, LessThan, type Repository } from 'typeorm';
import { AppError } from '../../common/app-error.js';
import { ERROR_CODES } from '../../common/error-codes.js';
import { isPostgresError } from '../../common/postgres-error.js';
import { BackgroundTaskEntity } from './background-task.entity.js';

type Output = NonNullable<BackgroundTaskEntity['output']>;
function conflict(): never {
  throw new AppError({
    code: ERROR_CODES.TASK_CONFLICT,
    status: 409,
    message: '任务不存在或状态已变更，请刷新后重试',
  });
}

@Injectable()
export class BackgroundTasksService {
  constructor(
    @InjectRepository(BackgroundTaskEntity)
    private readonly tasks: Repository<BackgroundTaskEntity>,
    @Inject(DataSource) private readonly db: DataSource,
  ) {}

  async list(ownerId: string) {
    return this.tasks.find({
      where: { ownerId },
      order: { createdAt: 'DESC' },
      take: 50,
      select: {
        id: true,
        status: true,
        progress: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  }
  async enqueue(
    ownerId: string,
    allowed?: readonly string[],
    retryId?: string,
  ) {
    const queued = {
      status: 'queued' as const,
      progress: 0,
      runId: null,
      allowedIds: allowed ? [...allowed] : null,
    };
    try {
      if (retryId) {
        const update = await this.tasks.update(
          { id: retryId, ownerId, status: 'failed' },
          queued,
        );
        if (!update.affected) conflict();
        return { id: retryId };
      }
      const task = await this.tasks.save({ ...queued, ownerId });
      return { id: task.id };
    } catch (error) {
      if (isPostgresError(error, 'uniqueViolation', 'task_active_owner'))
        conflict();
      throw error;
    }
  }
  async cancel(ownerId: string, id: string) {
    const update = await this.tasks.update(
      { ownerId, id, status: In(['queued', 'running']) },
      { status: 'cancelled', runId: null, allowedIds: null },
    );
    if (!update.affected) conflict();
    return { id };
  }
  async download(ownerId: string, id: string, allowed?: readonly string[]) {
    const task = await this.tasks.findOne({
      where: { ownerId, id, status: 'completed' },
      select: { output: true, id: true },
    });
    if (!task?.output) conflict();
    const scope = allowed ? new Set(allowed) : undefined;
    return task.output.filter(
      (row) => !scope || (!!row.uploaderId && scope.has(row.uploaderId)),
    );
  }
  // AI modified: claim in a short transaction. Terminal writes cannot revive a cancelled job.
  async runNext(
    read: (
      allowed: readonly string[] | undefined,
      cursor: string | undefined,
    ) => Promise<{ rows: Output; total?: number }>,
  ) {
    // AI modified: a timed-out worker must not write progress or results into a retry.
    const runId = randomUUID();
    const task = await this.db.transaction(async (manager) => {
      const repo = manager.getRepository(BackgroundTaskEntity);
      const next = await repo.findOne({
        where: { status: 'queued' },
        select: { id: true, ownerId: true, allowedIds: true },
        order: { createdAt: 'ASC' },
        lock: { mode: 'pessimistic_write', onLocked: 'skip_locked' },
      });
      if (next)
        await repo.update(next.id, { status: 'running', runId, progress: 1 });
      return next;
    });
    if (!task) return;
    const where = { id: task.id, runId, status: 'running' as const };
    const output: Output = [];
    try {
      // AI modified: estimate progress against the actual scoped count at the start of the export.
      let total = 0;
      for (;;) {
        const batch = await read(
          task.allowedIds ?? undefined,
          output.at(-1)?.id,
        );
        total = batch.total ?? total;
        if (total > 10000) throw Error('Export limit exceeded');
        if (!batch.rows.length) break;
        output.push(...batch.rows);
        if (output.length > 10000) throw Error('Export limit exceeded');
        const step = await this.tasks.update(where, {
          progress: Math.min(
            99,
            Math.max(1, Math.floor((100 * output.length) / Math.max(total, 1))),
          ),
        });
        if (!step.affected) return;
      }
      const done = await this.tasks.update(where, {
        status: 'completed',
        progress: 100,
        output,
        runId: null,
        allowedIds: null,
      });
      if (done.affected) return { ownerId: task.ownerId, completed: true };
    } catch {
      const failed = await this.tasks.update(where, {
        status: 'failed',
        runId: null,
        allowedIds: null,
      });
      if (failed.affected) return { ownerId: task.ownerId, completed: false };
    }
  }
  async maintain() {
    await this.tasks.update(
      { status: 'running', updatedAt: LessThan(new Date(Date.now() - 600000)) },
      { status: 'failed', runId: null, allowedIds: null },
    );
    await this.tasks.delete({
      status: In(['completed', 'failed', 'cancelled']),
      updatedAt: LessThan(new Date(Date.now() - 7 * 86400000)),
    });
  }
}

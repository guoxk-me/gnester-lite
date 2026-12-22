import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { getConfigToken } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { AppError } from '../../common/app-error.js';
import { ERROR_CODES } from '../../common/error-codes.js';
import type { AiConfiguration } from '../../config/ai.config.js';
import { AiRun, AiUsageDaily } from './ai.entity.js';
import { AiHistoryService, conflict } from './ai-history.service.js';
import { AiSummaryService } from './ai-summary.service.js';
import type { Turn, Emit } from './ai.types.js';
import { ChatProvider } from './providers/chat-provider.js';

@Injectable()
export class AiGatewayService {
  constructor(
    @Inject(DataSource) private readonly db: DataSource,
    @Inject(getConfigToken('ai')) private readonly ai: AiConfiguration,
    @Inject(AiHistoryService) private readonly history: AiHistoryService,
    @Inject(ChatProvider) private readonly model: ChatProvider,
    @Inject(AiSummaryService) private readonly summaries: AiSummaryService,
  ) {}
  async stream(
    accountId: string,
    id: string,
    turn: Turn,
    signal: AbortSignal,
    emit: Emit,
  ) {
    const day = new Date().toISOString().slice(0, 10),
      lease = randomUUID();
    const config = this.ai;
    const { run, messages, remaining } = await this.db.transaction(
      async (manager) => {
        // AI modified: serialize account quota checks without holding a DB connection during generation.
        await manager
          .createQueryBuilder()
          .insert()
          .into(AiUsageDaily)
          .values({ accountId, day })
          .orIgnore()
          .execute();
        const quota = await manager.findOneOrFail(AiUsageDaily, {
          where: { accountId, day },
          lock: { mode: 'pessimistic_write' },
        });
        if (quota.leaseUntil && quota.leaseUntil.getTime() > Date.now())
          conflict();
        if (Date.now() - quota.windowStart.getTime() > 60000) {
          quota.windowStart = new Date();
          quota.attempts = 0;
        }
        const remaining =
          config.dailyTokenLimitPerAccount -
          quota.promptTokens -
          quota.completionTokens;
        if (remaining <= 0 || quota.attempts >= config.maxRequestsPerMinute)
          throw new AppError({
            status: 429,
            code: ERROR_CODES.AI_LIMIT,
            message: '已达到 AI 使用限额',
          });
        const pending = await this.history.begin(manager, accountId, id, turn);
        if (pending.run.calls >= config.maxModelCallsPerRun) {
          await manager.update(AiRun, turn.runId, {
            status: 'limit',
            finishedAt: new Date(),
          });
          return { ...pending, remaining: 0 };
        }
        await manager.update(AiRun, turn.runId, {
          status: 'running',
          calls: ++pending.run.calls,
        });
        await manager.update(
          AiUsageDaily,
          { accountId, day },
          {
            lease,
            leaseUntil: new Date(Date.now() + config.requestTimeoutMs + 20000),
            attempts: quota.attempts + 1,
            windowStart: quota.windowStart,
          },
        );
        return { ...pending, remaining };
      },
    );
    if (!remaining) {
      emit('done', { finish: 'limit' });
      return;
    }
    const usage = { promptTokens: 0, completionTokens: 0 };
    // AI modified: only visible text survives a cancelled generation, never unfinished tool calls.
    let partialText = '';
    let summaryCalls = 0;
    try {
      emit('run', { runId: run.id, status: 'running' });
      const reply = await this.model.complete(
        turn,
        messages,
        AbortSignal.any([signal, AbortSignal.timeout(config.requestTimeoutMs)]),
        (text) => {
          signal.throwIfAborted();
          partialText += text;
          emit('text-delta', { text });
        },
        Math.min(config.maxOutputTokens, remaining),
      );
      Object.assign(usage, reply.usage);
      const left = remaining - usage.promptTokens - usage.completionTokens;
      if (
        reply.calls.length &&
        (run.calls >= config.maxModelCallsPerRun || left <= 0)
      ) {
        reply.calls = [];
        reply.limit = true;
      }
      const status = reply.limit
        ? 'limit'
        : reply.calls.length
          ? 'waiting'
          : 'completed';
      const shouldSummarize =
        status === 'completed' &&
        left > 256 &&
        run.calls < config.maxModelCallsPerRun;
      summaryCalls = Number(shouldSummarize);
      const summary = shouldSummarize
        ? await this.summaries.summarize(
            run.goal,
            reply.text,
            usage,
            signal,
            Math.min(config.maxOutputTokens, left, 1024),
          )
        : {};
      signal.throwIfAborted();
      await this.db.transaction(async (manager) => {
        // AI modified: lock the conversation before the run, just as begin and interrupt do.
        // The entire reply rolls back if cancellation won the race.
        await this.history.saveReply(manager, run, turn, reply);
        signal.throwIfAborted();
        const saved = await manager.update(
          AiRun,
          { id: run.id, status: 'running', calls: run.calls },
          {
            status,
            finishedAt: status === 'waiting' ? null : new Date(),
            ...summary,
            calls: run.calls + summaryCalls,
            promptTokens: run.promptTokens + usage.promptTokens,
            completionTokens: run.completionTokens + usage.completionTokens,
          },
        );
        if (!saved.affected) conflict();
      });
      for (const call of reply.calls) emit('tool-call', call);
      emit('usage', usage);
      emit('done', {
        finish: reply.limit
          ? 'limit'
          : reply.calls.length
            ? 'tool-calls'
            : 'stop',
      });
    } catch {
      await this.history.interrupt(run, partialText, usage, summaryCalls);
      if (!signal.aborted) emit('error', { code: 'AI_PROVIDER_ERROR' });
    } finally {
      await this.db.manager.update(
        AiUsageDaily,
        { accountId, day, lease },
        {
          lease: null,
          leaseUntil: null,
          promptTokens: () =>
            'prompt_tokens + ' + Math.max(0, Math.floor(usage.promptTokens)),
          completionTokens: () =>
            'completion_tokens + ' +
            Math.max(0, Math.floor(usage.completionTokens)),
        },
      );
    }
  }
}

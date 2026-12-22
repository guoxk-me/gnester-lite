import { Inject, Injectable } from '@nestjs/common';
import { DataSource, EntityManager, In, IsNull } from 'typeorm';
import { AppError } from '../../common/app-error.js';
import { ERROR_CODES } from '../../common/error-codes.js';
import { escapeLikePattern } from '../../common/request-parsers.js';
import type { Pagination } from '../../common/pagination.js';
import { AiConversation, AiMessage, AiRun, AiRunStep } from './ai.entity.js';
import type {
  Checkpoint,
  HistoryQuery,
  StepUpdate,
  TokenUsage,
  Turn,
} from './ai.types.js';
import type { Completion } from './providers/chat-provider.js';

function missing(): never {
  throw new AppError({
    status: 404,
    code: ERROR_CODES.AI_NOT_FOUND,
    message: '会话或任务不存在',
  });
}
export function conflict(): never {
  throw new AppError({
    status: 409,
    code: ERROR_CODES.AI_CONFLICT,
    message: '任务状态已变化，请刷新会话',
  });
}

@Injectable()
export class AiHistoryService {
  constructor(@Inject(DataSource) private readonly db: DataSource) {}
  async conversations(accountId: string, { page, pageSize }: Pagination) {
    const [records, total] = await this.db.manager.findAndCount(
      AiConversation,
      {
        where: { accountId },
        order: { updatedAt: 'DESC' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      },
    );
    return { records, total };
  }
  create(accountId: string, title: string) {
    return this.db.manager.save(AiConversation, { accountId, title });
  }
  async rename(accountId: string, id: string, title: string) {
    if (
      !(
        await this.db.manager.update(
          AiConversation,
          { id, accountId },
          { title, updatedAt: new Date() },
        )
      ).affected
    )
      missing();
    return { id, title };
  }
  async remove(accountId: string, id: string) {
    if (
      !(await this.db.manager.delete(AiConversation, { id, accountId }))
        .affected
    )
      missing();
    return { deleted: true };
  }
  async conversation(accountId: string, id: string) {
    const manager = this.db.manager;
    const conversation =
      (await manager.findOneBy(AiConversation, { id, accountId })) ?? missing();
    const messages = await manager.find(AiMessage, {
      where: { conversationId: id, role: In(['user', 'assistant']) },
      select: {
        id: true,
        role: true,
        content: true,
        runId: true,
        seq: true,
        toolCalls: true,
      },
      order: { seq: 'ASC' },
    });
    const runs = await manager.find(AiRun, {
      where: { accountId, conversationId: id },
      order: { startedAt: 'ASC' },
    });
    const steps = await manager.find(AiRunStep, {
      where: { runId: In(runs.map((run) => run.id)) },
      order: { seq: 'ASC' },
    });
    return Object.assign(conversation, {
      // AI modified: link text and tool batches without exposing model arguments or reasoning.
      messages: messages.map(({ toolCalls, ...row }) => ({
        ...row,
        ...(toolCalls?.length
          ? { toolCallIds: toolCalls.map((call) => call.callId) }
          : {}),
      })),
      runs: runs.map((run) =>
        Object.assign(run, {
          steps: steps.filter((step) => step.runId === run.id),
        }),
      ),
    });
  }
  async search(
    accountId: string,
    { page, pageSize, q, toolName, days }: HistoryQuery,
  ) {
    const query = this.db
      .getRepository(AiRun)
      .createQueryBuilder('r')
      .where('r.account_id = :accountId', { accountId });
    if (q)
      query.andWhere(
        "(r.goal || ' ' || r.title || ' ' || r.summary) ILIKE :q",
        { q: '%' + escapeLikePattern(q) + '%' },
      );
    if (days)
      query.andWhere('r.started_at >= :since', {
        since: new Date(Date.now() - days * 86400000),
      });
    if (toolName)
      query.andWhere(
        'EXISTS (SELECT 1 FROM ai_run_steps s WHERE s.run_id = r.id AND s.tool_name = :toolName)',
        { toolName },
      );
    const [runs, total] = await query
      .orderBy('r.started_at', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getManyAndCount();
    const steps = await this.db.manager.find(AiRunStep, {
      select: { runId: true, toolName: true },
      where: { runId: In(runs.map((run) => run.id)) },
    });
    return {
      records: runs.map((run) =>
        Object.assign(run, {
          tools: [
            ...new Set(
              steps
                .filter((step) => step.runId === run.id)
                .map((step) => step.toolName),
            ),
          ],
        }),
      ),
      total,
    };
  }
  async run(accountId: string, id: string) {
    const run =
      (await this.db.manager.findOneBy(AiRun, { id, accountId })) ?? missing();
    const steps = await this.db.manager.find(AiRunStep, {
      where: { runId: id },
      order: { seq: 'ASC' },
    });
    return Object.assign(run, { steps });
  }
  async checkpoint(accountId: string, id: string, update: Checkpoint) {
    return this.db.transaction(async (manager) => {
      const run =
        (await manager.findOne(AiRun, {
          where: { id, accountId },
          lock: { mode: 'pessimistic_write' },
        })) ?? missing();
      if (update.kind === 'cancel') {
        if (!run.finishedAt)
          await manager.update(AiRun, id, {
            status: 'cancelled',
            finishedAt: new Date(),
          });
      } else {
        if (run.status !== 'waiting') conflict();
        await this.recordSteps(manager, run, update.steps);
      }
      return { id };
    });
  }
  private async recordSteps(
    manager: EntityManager,
    run: AiRun,
    updates: StepUpdate[],
  ) {
    for (const update of updates) {
      const step =
        (await manager.findOneBy(AiRunStep, {
          runId: run.id,
          callId: update.callId,
        })) ?? missing();
      if (step.finishedAt) conflict();
      if (update.status === 'approved') {
        if (
          run.mode !== 'execute' ||
          step.risk !== 'write' ||
          !update.approvalKey ||
          !update.operationId ||
          step.approvedAt
        )
          conflict();
        step.approvalKey = update.approvalKey;
        step.operationId = update.operationId;
        step.approvedAt = new Date();
      } else {
        if (
          step.risk === 'write' &&
          update.status === 'succeeded' &&
          !step.approvedAt
        )
          conflict();
        step.resultSummary = update.output ?? {};
        // AI modified: retry only a failed, confirmed write. Earlier successful steps are immutable.
        if (update.status !== 'failed' || !step.approvedAt)
          step.finishedAt = new Date();
      }
      step.status = update.status;
      await manager.save(step);
    }
  }
  async begin(
    manager: EntityManager,
    accountId: string,
    id: string,
    turn: Turn,
  ) {
    const conversation =
      (await manager.findOne(AiConversation, {
        where: { id, accountId },
        lock: { mode: 'pessimistic_write' },
      })) ?? missing();
    const active = await manager.findOne(AiRun, {
      where: { conversationId: id, accountId, finishedAt: IsNull() },
      lock: { mode: 'pessimistic_write' },
    });
    const runId = turn.runId;
    let seq =
      (await manager.maximum(AiMessage, 'seq', { conversationId: id })) ?? 0;
    let run: AiRun;
    if (turn.input.kind === 'user') {
      if (active || (await manager.existsBy(AiRun, { id: runId }))) conflict();
      await manager.insert(AiRun, {
        id: runId,
        accountId,
        conversationId: id,
        mode: turn.mode,
        goal: turn.input.text,
        title: turn.input.text.slice(0, 100),
      });
      await manager.insert(AiMessage, {
        conversationId: id,
        runId,
        seq: ++seq,
        role: 'user',
        content: turn.input.text,
      });
      run = await manager.findOneByOrFail(AiRun, { id: runId });
    } else {
      if (!active || active.id !== runId || active.mode !== turn.mode)
        conflict();
      run = active;
      if (turn.input.kind === 'tool-results') {
        if (run.status !== 'waiting') conflict();
        await this.recordSteps(manager, run, turn.input.results);
      }
      if (run.status === 'waiting') {
        const steps = await manager.find(AiRunStep, {
          where: { runId },
          order: { seq: 'ASC' },
        });
        if (steps.some((step) => !step.finishedAt)) conflict();
        // AI modified: reconstruct the entire last tool batch in call order, even after a reload.
        const previous = await manager.findOne(AiMessage, {
          where: { runId, role: 'assistant' },
          order: { seq: 'DESC' },
        });
        for (const call of previous?.toolCalls ?? []) {
          const step =
            steps.find((step) => step.callId === call.callId) ?? conflict();
          await manager.insert(AiMessage, {
            conversationId: id,
            runId,
            seq: ++seq,
            role: 'tool',
            toolCallId: step.callId,
            content: JSON.stringify({
              untrusted: true,
              status: step.status,
              output: step.resultSummary,
            }),
          });
        }
      }
    }
    await manager.update(AiConversation, conversation.id, {
      updatedAt: new Date(),
    });
    // AI modified: preserve this run's tool pairs, fetching only the prior dialogue that still fits.
    const messages = await manager
      .getRepository(AiMessage)
      .createQueryBuilder('m')
      .addSelect('m.reasoningContent')
      .where('m.conversation_id = :id AND m.run_id = :runId', { id, runId })
      // AI modified: keep interrupted text available to readers but never feed an unfinished answer to the model.
      .andWhere("(m.role <> 'assistant' OR m.tool_calls IS NOT NULL)")
      .orderBy('m.seq', 'ASC')
      .getMany();
    const remaining = 30 - messages.length;
    if (remaining > 0) {
      const previous = await manager
        .getRepository(AiMessage)
        .createQueryBuilder('m')
        .innerJoin(AiRun, 'r', 'r.id = m.run_id')
        .where('m.conversation_id = :id AND r.account_id = :accountId', {
          id,
          accountId,
        })
        .andWhere(
          "r.status = 'completed' AND m.role IN ('user', 'assistant') AND m.tool_calls IS NULL",
        )
        .orderBy('m.seq', 'DESC')
        .limit(remaining)
        .getMany();
      messages.unshift(...previous.reverse());
    }
    return { run, messages };
  }
  // AI modified: the cancel checkpoint can arrive on either side of the SSE disconnect.
  async interrupt(
    run: AiRun,
    text: string,
    usage: TokenUsage,
    extraCalls: number,
  ) {
    await this.db.transaction(async (manager) => {
      // Take locks in the same order as begin(), including when a retry races a late disconnect.
      const conversation = await manager.findOne(AiConversation, {
        where: { id: run.conversationId, accountId: run.accountId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!conversation) return;
      const current = await manager.findOne(AiRun, {
        where: {
          id: run.id,
          conversationId: conversation.id,
          calls: run.calls,
        },
        lock: { mode: 'pessimistic_write' },
      });
      if (!current || !['running', 'cancelled'].includes(current.status))
        return;
      if (
        current.status === 'cancelled' &&
        run.status !== 'interrupted' &&
        (await manager.existsBy(AiMessage, {
          runId: run.id,
          role: 'assistant',
          toolCalls: IsNull(),
        }))
      )
        return;
      await manager.update(AiRun, run.id, {
        status: current.status === 'cancelled' ? 'cancelled' : 'interrupted',
        calls: run.calls + extraCalls,
        promptTokens: current.promptTokens + usage.promptTokens,
        completionTokens: current.completionTokens + usage.completionTokens,
      });
      if (text) await this.appendMessage(manager, run, text);
    });
  }

  private async appendMessage(
    manager: EntityManager,
    run: AiRun,
    text: string,
    toolReply?: Completion,
  ) {
    const conversationId = run.conversationId;
    // AI modified: allocate the sequence under the conversation lock even if a new turn started after cancellation.
    await manager.update(AiConversation, conversationId, {
      updatedAt: new Date(),
    });
    // AI modified: replace the partial only when new text or a complete tool batch is ready.
    if (
      run.status === 'interrupted' ||
      (run.status === 'running' && run.calls > 1)
    )
      await manager.delete(AiMessage, {
        runId: run.id,
        role: 'assistant',
        toolCalls: IsNull(),
      });
    const seq =
      (await manager.maximum(AiMessage, 'seq', { conversationId })) ?? 0;
    const message = manager.create(AiMessage, {
      conversationId,
      runId: run.id,
      seq: seq + 1,
      role: 'assistant',
      content: text,
      reasoningContent: toolReply?.reasoning ?? null,
    });
    message.toolCalls = toolReply?.calls ?? null;
    await manager.save(message);
  }

  async saveReply(
    manager: EntityManager,
    run: AiRun,
    turn: Turn,
    reply: Completion,
  ) {
    const runId = run.id;
    await this.appendMessage(
      manager,
      run,
      reply.text,
      reply.calls.length ? reply : undefined,
    );
    if (!reply.calls.length) return;
    let stepNumber = await manager.countBy(AiRunStep, { runId });
    for (const call of reply.calls) {
      const risk =
        turn.tools.find((tool) => tool.name === call.name)?.risk ?? conflict();
      const step = manager.create(AiRunStep, {
        runId,
        callId: call.callId,
        toolName: call.name,
        seq: ++stepNumber,
        risk,
      });
      step.arguments = call.arguments;
      await manager.save(step);
    }
  }
}

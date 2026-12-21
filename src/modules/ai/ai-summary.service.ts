import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { ChatProvider } from './providers/chat-provider.js';
import type { TokenUsage } from './ai.types.js';

@Injectable()
export class AiSummaryService {
  constructor(@Inject(ChatProvider) private readonly model: ChatProvider) {}
  async summarize(
    goal: string,
    reply: string,
    usage: TokenUsage,
    signal: AbortSignal,
    maxTokens: number,
  ) {
    // AI modified: an unavailable summary must never invalidate a completed business action.
    try {
      const summary = await this.model.summarize(
        goal,
        reply,
        AbortSignal.any([signal, AbortSignal.timeout(12000)]),
        maxTokens,
      );
      usage.promptTokens += summary.usage.promptTokens;
      usage.completionTokens += summary.usage.completionTokens;
      return z
        .object({
          title: z.string().min(1).max(128),
          summary: z.string().max(1000),
          tags: z.array(z.string().max(40)).max(12),
        })
        .parse(JSON.parse(summary.json) as unknown);
    } catch {
      return {
        title: goal.slice(0, 100),
        summary: reply.slice(0, 300),
        tags: [],
      };
    }
  }
}

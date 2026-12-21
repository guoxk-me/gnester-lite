import type { AiMessage } from '../ai.entity.js';
import type { Call, TokenUsage, Turn } from '../ai.types.js';

export interface Completion {
  text: string;
  reasoning: string;
  calls: Call[];
  usage: TokenUsage;
  limit: boolean;
}
// AI modified: only the adapter knows vendor-specific streaming and reasoning fields.
export abstract class ChatProvider {
  abstract complete(
    turn: Turn,
    messages: AiMessage[],
    signal: AbortSignal,
    onText: (chunk: string) => void,
    maxTokens: number,
  ): Promise<Completion>;
  abstract summarize(
    goal: string,
    reply: string,
    signal: AbortSignal,
    maxTokens: number,
  ): Promise<{ json: string; usage: TokenUsage }>;
}

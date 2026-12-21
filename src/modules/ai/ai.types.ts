import type { Pagination } from '../../common/pagination.js';
export type Risk = 'read' | 'ui' | 'write';
export interface Tool {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  risk: Risk;
}
export interface Call {
  approvalId?: string;
  callId: string;
  name: string;
  arguments: Record<string, unknown>;
}
export interface StepUpdate {
  callId: string;
  status: 'approved' | 'succeeded' | 'failed' | 'rejected';
  approvalKey?: string;
  operationId?: string;
  output?: Record<string, unknown>;
}
export type Checkpoint =
  { kind: 'cancel' } | { kind: 'steps'; steps: StepUpdate[] };
export interface Turn {
  runId: string;
  mode: 'read' | 'execute';
  language: string;
  input:
    | { kind: 'user'; text: string }
    | { kind: 'resume' }
    | { kind: 'tool-results'; results: StepUpdate[] };
  page?: { name: string; title: string; path: string };
  tools: Tool[];
}
export interface HistoryQuery extends Pagination {
  q?: string;
  toolName?: string;
  days?: number;
}
export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
}
export type Emit = (event: string, payload: object) => void;

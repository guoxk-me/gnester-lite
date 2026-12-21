import { Entity, Column, PrimaryColumn, PrimaryGeneratedColumn } from 'typeorm';
import type { Call } from './ai.types.js';
// AI modified: keep model-only reasoning and serialized tool replies out of the conversation DTO.

@Entity('ai_conversations')
export class AiConversation {
  @PrimaryGeneratedColumn('uuid')
  id!: string;
  @Column({ name: 'account_id', type: 'uuid' })
  accountId!: string;
  @Column({ name: 'title', type: 'varchar', length: 128 })
  title!: string;
  @Column({ name: 'created_at', type: 'timestamptz', default: () => 'now()' })
  createdAt!: Date;
  @Column({ name: 'updated_at', type: 'timestamptz', default: () => 'now()' })
  updatedAt!: Date;
}

@Entity('ai_runs')
export class AiRun {
  @PrimaryGeneratedColumn('uuid')
  id!: string;
  @Column({ name: 'conversation_id', type: 'uuid' })
  conversationId!: string;
  @Column({ name: 'account_id', type: 'uuid' })
  accountId!: string;
  @Column({ name: 'mode', type: 'varchar', length: 8 })
  mode!: string;
  @Column({ name: 'goal', type: 'text' })
  goal!: string;
  @Column({ name: 'status', type: 'varchar', length: 16, default: 'running' })
  status!: string;
  @Column({ name: 'title', type: 'varchar', length: 128, default: '' })
  title!: string;
  @Column({ name: 'summary', type: 'text', default: '' })
  summary!: string;
  @Column({ name: 'tags', type: 'text', array: true, default: '{}' })
  tags!: string[];
  @Column({ name: 'calls', type: 'int', default: 0 })
  calls!: number;
  @Column({ name: 'prompt_tokens', type: 'int', default: 0 })
  promptTokens!: number;
  @Column({ name: 'completion_tokens', type: 'int', default: 0 })
  completionTokens!: number;
  @Column({ name: 'started_at', type: 'timestamptz', default: () => 'now()' })
  startedAt!: Date;
  @Column({ name: 'finished_at', type: 'timestamptz', nullable: true })
  finishedAt!: Date | null;
}

@Entity('ai_messages')
export class AiMessage {
  @PrimaryGeneratedColumn('uuid')
  id!: string;
  @Column({ name: 'conversation_id', type: 'uuid' })
  conversationId!: string;
  @Column({ name: 'run_id', type: 'uuid' })
  runId!: string;
  @Column({ name: 'seq', type: 'int' })
  seq!: number;
  @Column({ name: 'role', type: 'varchar', length: 16 })
  role!: string;
  @Column({ name: 'content', type: 'text' })
  content!: string;
  @Column({ name: 'tool_calls', type: 'jsonb', nullable: true })
  toolCalls!: Call[] | null;
  @Column({
    name: 'tool_call_id',
    type: 'varchar',
    length: 128,
    nullable: true,
  })
  toolCallId!: string | null;
  @Column({
    name: 'reasoning_content',
    type: 'text',
    nullable: true,
    select: false,
  })
  reasoningContent!: string | null;
  @Column({ name: 'created_at', type: 'timestamptz', default: () => 'now()' })
  createdAt!: Date;
}

@Entity('ai_run_steps')
export class AiRunStep {
  @PrimaryGeneratedColumn('uuid')
  id!: string;
  @Column({ name: 'run_id', type: 'uuid' })
  runId!: string;
  @Column({ name: 'seq', type: 'int' })
  seq!: number;
  @Column({ name: 'call_id', type: 'varchar', length: 128 })
  callId!: string;
  @Column({ name: 'tool_name', type: 'varchar', length: 64 })
  toolName!: string;
  @Column({ name: 'risk', type: 'varchar', length: 16 })
  risk!: string;
  @Column({ name: 'arguments', type: 'jsonb' })
  arguments!: Record<string, unknown>;
  @Column({ name: 'approval_key', type: 'varchar', length: 64, nullable: true })
  approvalKey!: string | null;
  @Column({ name: 'operation_id', type: 'uuid', nullable: true })
  operationId!: string | null;
  @Column({ name: 'status', type: 'varchar', length: 16, default: 'pending' })
  status!: string;
  @Column({ name: 'result_summary', type: 'jsonb', nullable: true })
  resultSummary!: Record<string, unknown> | null;
  @Column({ name: 'approved_at', type: 'timestamptz', nullable: true })
  approvedAt!: Date | null;
  @Column({ name: 'finished_at', type: 'timestamptz', nullable: true })
  finishedAt!: Date | null;
}

@Entity('ai_usage_daily')
export class AiUsageDaily {
  @PrimaryColumn({ name: 'account_id', type: 'uuid' })
  accountId!: string;
  @PrimaryColumn({ name: 'day', type: 'date' })
  day!: string;
  @Column({ name: 'prompt_tokens', type: 'int', default: 0 })
  promptTokens!: number;
  @Column({ name: 'completion_tokens', type: 'int', default: 0 })
  completionTokens!: number;
  @Column({ name: 'attempts', type: 'int', default: 0 })
  attempts!: number;
  @Column({ name: 'window_start', type: 'timestamptz', default: () => 'now()' })
  windowStart!: Date;
  @Column({ name: 'lease', type: 'uuid', nullable: true })
  lease!: string | null;
  @Column({ name: 'lease_until', type: 'timestamptz', nullable: true })
  leaseUntil!: Date | null;
}

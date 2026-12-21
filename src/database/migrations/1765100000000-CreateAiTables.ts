import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateAiTables1765100000000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query(`ALTER TABLE completed_writes ALTER COLUMN resource_id DROP NOT NULL, ADD COLUMN result jsonb;
      CREATE TABLE ai_conversations (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        account_id uuid NOT NULL,
        title varchar(128) NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE ai_runs (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        conversation_id uuid NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
        account_id uuid NOT NULL,
        mode varchar(8) NOT NULL,
        goal text NOT NULL,
        status varchar(16) NOT NULL DEFAULT 'running',
        title varchar(128) NOT NULL DEFAULT '',
        summary text NOT NULL DEFAULT '',
        tags text[] NOT NULL DEFAULT '{}',
        calls int NOT NULL DEFAULT 0,
        prompt_tokens int NOT NULL DEFAULT 0,
        completion_tokens int NOT NULL DEFAULT 0,
        started_at timestamptz NOT NULL DEFAULT now(),
        finished_at timestamptz
      );
      CREATE TABLE ai_messages (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        conversation_id uuid NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
        run_id uuid NOT NULL REFERENCES ai_runs(id) ON DELETE CASCADE,
        seq int NOT NULL,
        role varchar(16) NOT NULL,
        content text NOT NULL,
        tool_calls jsonb,
        tool_call_id varchar(128),
        reasoning_content text,
        created_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE(conversation_id, seq)
      );
      CREATE TABLE ai_run_steps (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        run_id uuid NOT NULL REFERENCES ai_runs(id) ON DELETE CASCADE,
        seq int NOT NULL,
        call_id varchar(128) NOT NULL,
        tool_name varchar(64) NOT NULL,
        risk varchar(16) NOT NULL,
        arguments jsonb NOT NULL,
        approval_key varchar(64),
        operation_id uuid,
        status varchar(16) NOT NULL DEFAULT 'pending',
        result_summary jsonb,
        approved_at timestamptz,
        finished_at timestamptz,
        UNIQUE(run_id, seq),
        UNIQUE(run_id, call_id)
      );
      CREATE TABLE ai_usage_daily (
        account_id uuid NOT NULL,
        day date NOT NULL,
        prompt_tokens int NOT NULL DEFAULT 0,
        completion_tokens int NOT NULL DEFAULT 0,
        attempts int NOT NULL DEFAULT 0,
        window_start timestamptz NOT NULL DEFAULT now(),
        lease uuid,
        lease_until timestamptz,
        PRIMARY KEY(account_id, day)
      );
      CREATE INDEX ai_conversations_owner ON ai_conversations(account_id,updated_at DESC);
      CREATE INDEX ai_runs_owner ON ai_runs(account_id,started_at DESC);
      CREATE INDEX ai_runs_conversation ON ai_runs(conversation_id,started_at DESC);
      CREATE INDEX ai_steps_pending ON ai_run_steps(operation_id) WHERE finished_at IS NULL;
      CREATE INDEX ai_steps_tool ON ai_run_steps(tool_name,run_id);`);
    // AI modified: permission errors must roll back only the optional index, not the whole migration.
    await runner.query(`DO $$ BEGIN
   CREATE EXTENSION IF NOT EXISTS pg_trgm;
   CREATE INDEX ai_runs_search ON ai_runs USING gin ((goal || ' ' || title || ' ' || summary) gin_trgm_ops);
 EXCEPTION WHEN insufficient_privilege OR feature_not_supported OR undefined_file OR undefined_object THEN
   RAISE NOTICE 'Using unindexed AI history search';
 END $$`);
  }
  async down(runner: QueryRunner) {
    // AI modified: leave shared pg_trgm in place for other applications.
    await runner.query(`DROP TABLE ai_run_steps, ai_messages, ai_runs, ai_conversations, ai_usage_daily;
 DELETE FROM completed_writes WHERE resource_id IS NULL;
 ALTER TABLE completed_writes DROP COLUMN result, ALTER COLUMN resource_id SET NOT NULL;`);
  }
}

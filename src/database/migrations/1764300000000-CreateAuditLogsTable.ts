import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateAuditLogsTable1764300000000 implements MigrationInterface {
  name = 'CreateAuditLogsTable1764300000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "audit_logs" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "actor_user_id" uuid,
        "actor_username" character varying(64) NOT NULL,
        "actor_display_name" character varying(64) NOT NULL DEFAULT '',
        "action" character varying(64) NOT NULL,
        "target_type" character varying(64) NOT NULL,
        "target_id" character varying(64),
        "target_label" character varying(128) NOT NULL DEFAULT '',
        "status" character varying(16) NOT NULL DEFAULT 'success',
        "ip_address" character varying(64) NOT NULL DEFAULT '',
        "user_agent" character varying(255) NOT NULL DEFAULT '',
        "detail" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_audit_logs_id" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      CREATE INDEX "IDX_audit_logs_created_at" ON "audit_logs" ("created_at" DESC)
    `);
    await queryRunner.query(`
      CREATE INDEX "IDX_audit_logs_action" ON "audit_logs" ("action")
    `);
    await queryRunner.query(`
      CREATE INDEX "IDX_audit_logs_actor_user_id" ON "audit_logs" ("actor_user_id")
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "IDX_audit_logs_actor_user_id"`);
    await queryRunner.query(`DROP INDEX "IDX_audit_logs_action"`);
    await queryRunner.query(`DROP INDEX "IDX_audit_logs_created_at"`);
    await queryRunner.query(`DROP TABLE "audit_logs"`);
  }
}

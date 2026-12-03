import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddOperationalQueryIndexes1764900000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE INDEX "IDX_stored_files_uploader_created"
      ON "stored_files" ("uploader_id", "created_at" DESC)
    `);
    await queryRunner.query(`
      CREATE INDEX "IDX_audit_logs_actor_created"
      ON "audit_logs" ("actor_user_id", "created_at" DESC)
    `);
    await queryRunner.query(`
      CREATE INDEX "IDX_audit_logs_unlock_target_created"
      ON "audit_logs" ("target_id", "created_at" DESC)
      WHERE "action" = 'admin.login_unlocked' AND "status" = 'success'
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "IDX_audit_logs_unlock_target_created"`,
    );
    await queryRunner.query(`DROP INDEX "IDX_audit_logs_actor_created"`);
    await queryRunner.query(`DROP INDEX "IDX_stored_files_uploader_created"`);
  }
}

import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateStoredFilesTable1764450000000 implements MigrationInterface {
  name = 'CreateStoredFilesTable1764450000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "stored_files" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "storage_driver" character varying(24) NOT NULL DEFAULT 'local',
        "storage_key" character varying(255) NOT NULL,
        "original_name" character varying(255) NOT NULL,
        "mime_type" character varying(128) NOT NULL,
        "size_bytes" bigint NOT NULL,
        "sha256" character varying(64) NOT NULL,
        "category" character varying(64) NOT NULL DEFAULT 'general',
        "uploader_id" uuid,
        "uploader_name" character varying(64) NOT NULL DEFAULT 'System',
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_stored_files_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_stored_files_storage_key" UNIQUE ("storage_key"),
        CONSTRAINT "FK_stored_files_uploader_id" FOREIGN KEY ("uploader_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION
      )
    `);

    await queryRunner.query(`
      CREATE INDEX "IDX_stored_files_created_at"
      ON "stored_files" ("created_at" DESC)
    `);

    await queryRunner.query(`
      CREATE INDEX "IDX_stored_files_sha256"
      ON "stored_files" ("sha256")
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "IDX_stored_files_sha256"`);
    await queryRunner.query(`DROP INDEX "IDX_stored_files_created_at"`);
    await queryRunner.query(`DROP TABLE "stored_files"`);
  }
}

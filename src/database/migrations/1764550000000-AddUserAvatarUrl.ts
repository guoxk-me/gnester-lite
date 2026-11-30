import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddUserAvatarUrl1764550000000 implements MigrationInterface {
  name = 'AddUserAvatarUrl1764550000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
      ADD COLUMN "avatar_url" character varying(255)
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
      DROP COLUMN "avatar_url"
    `);
  }
}

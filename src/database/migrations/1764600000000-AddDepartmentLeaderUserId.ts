import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddDepartmentLeaderUserId1764600000000
  implements MigrationInterface
{
  name = 'AddDepartmentLeaderUserId1764600000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "departments"
      ADD COLUMN "leader_user_id" uuid NULL
    `);
    await queryRunner.query(`
      CREATE INDEX "IDX_departments_leader_user_id"
      ON "departments" ("leader_user_id")
    `);
    await queryRunner.query(`
      ALTER TABLE "departments"
      ADD CONSTRAINT "FK_departments_leader_user_id"
      FOREIGN KEY ("leader_user_id") REFERENCES "users" ("id") ON DELETE SET NULL
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "departments"
      DROP CONSTRAINT "FK_departments_leader_user_id"
    `);
    await queryRunner.query(`
      DROP INDEX "IDX_departments_leader_user_id"
    `);
    await queryRunner.query(`
      ALTER TABLE "departments"
      DROP COLUMN "leader_user_id"
    `);
  }
}

import type { MigrationInterface, QueryRunner } from 'typeorm';
export class AddRoleDataScope1764750000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner) {
    await queryRunner.query(
      `ALTER TABLE roles ADD COLUMN data_scope varchar(24) NOT NULL DEFAULT 'all' CHECK (data_scope IN ('all','dept_and_sub','dept','self','custom')), ADD COLUMN custom_dept_ids jsonb NOT NULL DEFAULT '[]'::jsonb`,
    );
  }
  async down(queryRunner: QueryRunner) {
    await queryRunner.query(
      'ALTER TABLE roles DROP COLUMN custom_dept_ids, DROP COLUMN data_scope',
    );
  }
}

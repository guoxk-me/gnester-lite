import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateCompletedWrites1764650000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE completed_writes (
      account_id uuid NOT NULL, operation varchar(32) NOT NULL, operation_id uuid NOT NULL,
      fingerprint varchar(64) NOT NULL, resource_id uuid NOT NULL,
      PRIMARY KEY (account_id, operation, operation_id)
    )`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE completed_writes');
  }
}

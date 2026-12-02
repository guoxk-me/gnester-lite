import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddReceiptCreationTime1764800000000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    // AI modified: give existing receipts a full retention period from this migration.
    await runner.query(
      'ALTER TABLE completed_writes ADD COLUMN created_at timestamptz NOT NULL DEFAULT now()',
    );
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query('ALTER TABLE completed_writes DROP COLUMN created_at');
  }
}

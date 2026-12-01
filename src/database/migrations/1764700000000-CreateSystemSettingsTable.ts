import type { MigrationInterface, QueryRunner } from 'typeorm';
export class CreateSystemSettingsTable1764700000000
  implements MigrationInterface
{
  async up(runner: QueryRunner) {
    await runner.query(
      'CREATE TABLE system_settings (key varchar(100) PRIMARY KEY, "group" varchar(50) NOT NULL, value_json jsonb NOT NULL, is_public boolean NOT NULL DEFAULT false, updated_by uuid, updated_at timestamptz NOT NULL DEFAULT now())',
    );
    await runner.query(
      'CREATE INDEX system_settings_group ON system_settings ("group")',
    );
  }
  async down(runner: QueryRunner) {
    await runner.query('DROP TABLE system_settings');
  }
}

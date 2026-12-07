import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateAccountFactors1764950000000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`CREATE TABLE account_factors (
      user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      totp_secret text, last_step integer NOT NULL DEFAULT -1, recovery_hash varchar(64)
    )`);
  }
  async down(runner: QueryRunner): Promise<void> {
    await runner.query('DROP TABLE account_factors');
  }
}

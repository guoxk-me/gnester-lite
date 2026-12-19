import type { MigrationInterface, QueryRunner } from 'typeorm';

// AI modified: keep the example reversible so it can be tried in an isolated database.
export class CreateProjectsTable implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query(`
      CREATE TABLE "projects" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "title" varchar(120) NOT NULL,
        "enabled" boolean NOT NULL DEFAULT true
      )
    `);
  }

  async down(runner: QueryRunner) {
    await runner.query('DROP TABLE "projects"');
  }
}

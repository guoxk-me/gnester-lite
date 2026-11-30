import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateDepartmentsAndUserDept1764500000000
  implements MigrationInterface
{
  name = 'CreateDepartmentsAndUserDept1764500000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "departments" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "parent_id" uuid,
        "code" character varying(64) NOT NULL,
        "name" character varying(64) NOT NULL,
        "leader_name" character varying(64) NOT NULL DEFAULT '',
        "sort_order" integer NOT NULL DEFAULT 0,
        "enabled" boolean NOT NULL DEFAULT true,
        "description" character varying(255) NOT NULL DEFAULT '',
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_departments_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_departments_code" UNIQUE ("code"),
        CONSTRAINT "FK_departments_parent_id" FOREIGN KEY ("parent_id") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
      )
    `);

    await queryRunner.query(`
      CREATE INDEX "IDX_departments_parent_sort"
      ON "departments" ("parent_id", "sort_order", "created_at")
    `);

    await queryRunner.query(`
      ALTER TABLE "users"
      ADD COLUMN "department_id" uuid
    `);

    await queryRunner.query(`
      ALTER TABLE "users"
      ADD CONSTRAINT "FK_users_department_id"
      FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
    `);

    await queryRunner.query(`
      CREATE INDEX "IDX_users_department_id" ON "users" ("department_id")
    `);

    // Seed 4 starter departments in a 2-level hierarchy.
    await queryRunner.query(`
      WITH root_dept AS (
        INSERT INTO "departments" ("parent_id", "code", "name", "leader_name", "sort_order", "enabled", "description")
        VALUES (NULL, 'hq', '总部', '系统管理员', 10, true, '公司总部与核心管理团队')
        RETURNING "id"
      )
      INSERT INTO "departments" ("parent_id", "code", "name", "leader_name", "sort_order", "enabled", "description")
      SELECT id, code, name, leader_name, sort_order, true, description
      FROM root_dept,
      (VALUES
        ('eng', '研发中心', '陈工', 10, '平台研发、架构与基础服务'),
        ('product', '产品设计部', '林微', 20, '产品规划与用户体验设计'),
        ('ops', '运营支持部', '周明', 30, '客户成功与平台日常运营')
      ) AS children(code, name, leader_name, sort_order, description)
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "IDX_users_department_id"`);
    await queryRunner.query(
      `ALTER TABLE "users" DROP CONSTRAINT "FK_users_department_id"`,
    );
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "department_id"`);
    await queryRunner.query(`DROP INDEX "IDX_departments_parent_sort"`);
    await queryRunner.query(`DROP TABLE "departments"`);
  }
}

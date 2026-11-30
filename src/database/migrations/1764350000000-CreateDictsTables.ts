import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateDictsTables1764350000000 implements MigrationInterface {
  name = 'CreateDictsTables1764350000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "dict_types" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "code" character varying(64) NOT NULL,
        "name" character varying(64) NOT NULL,
        "description" character varying(255) NOT NULL DEFAULT '',
        "is_system" boolean NOT NULL DEFAULT false,
        "enabled" boolean NOT NULL DEFAULT true,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_dict_types_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_dict_types_code" UNIQUE ("code")
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "dict_items" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "dict_type_id" uuid NOT NULL,
        "label" character varying(64) NOT NULL,
        "value" character varying(64) NOT NULL,
        "sort_order" integer NOT NULL DEFAULT 0,
        "color" character varying(24) NOT NULL DEFAULT 'default',
        "enabled" boolean NOT NULL DEFAULT true,
        "description" character varying(255) NOT NULL DEFAULT '',
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_dict_items_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_dict_items_type_value" UNIQUE ("dict_type_id", "value"),
        CONSTRAINT "FK_dict_items_dict_type_id" FOREIGN KEY ("dict_type_id") REFERENCES "dict_types"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
      )
    `);

    await queryRunner.query(`
      CREATE INDEX "IDX_dict_items_type_sort" ON "dict_items" ("dict_type_id", "sort_order", "created_at")
    `);

    // Seed 2 starter dictionaries so the UI is immediately rich and ready to test.
    await queryRunner.query(`
      WITH inserted_priority AS (
        INSERT INTO "dict_types" ("code", "name", "description", "is_system", "enabled")
        VALUES ('priority_level', '优先级', '工单与任务通用优先级分级', false, true)
        RETURNING "id"
      )
      INSERT INTO "dict_items" ("dict_type_id", "label", "value", "sort_order", "color", "enabled", "description")
      SELECT id, label, value, sort_order, color, true, description
      FROM inserted_priority,
      (VALUES
        ('高', 'high', 10, 'destructive', '需立即处理的紧急事项'),
        ('中', 'medium', 20, 'warning', '常规排期处理'),
        ('低', 'low', 30, 'secondary', '可延后处理')
      ) AS items(label, value, sort_order, color, description)
    `);

    await queryRunner.query(`
      WITH inserted_notice AS (
        INSERT INTO "dict_types" ("code", "name", "description", "is_system", "enabled")
        VALUES ('notice_type', '通知类型', '系统站内通知与公告分类', false, true)
        RETURNING "id"
      )
      INSERT INTO "dict_items" ("dict_type_id", "label", "value", "sort_order", "color", "enabled", "description")
      SELECT id, label, value, sort_order, color, true, description
      FROM inserted_notice,
      (VALUES
        ('系统公告', 'announcement', 10, 'default', '平台级通知与维护公告'),
        ('安全提醒', 'security', 20, 'warning', '登录异常、密码过期等安全提示'),
        ('版本更新', 'release', 30, 'success', '新功能发布与变更日志')
      ) AS items(label, value, sort_order, color, description)
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "IDX_dict_items_type_sort"`);
    await queryRunner.query(`DROP TABLE "dict_items"`);
    await queryRunner.query(`DROP TABLE "dict_types"`);
  }
}

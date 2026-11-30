import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateNotificationsTables1764400000000
  implements MigrationInterface
{
  name = 'CreateNotificationsTables1764400000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "announcements" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "title" character varying(120) NOT NULL,
        "content" text NOT NULL,
        "category" character varying(64) NOT NULL DEFAULT 'announcement',
        "target_scope" character varying(24) NOT NULL DEFAULT 'all',
        "target_ids" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "link_url" character varying(255),
        "sender_id" uuid,
        "sender_name" character varying(64) NOT NULL DEFAULT 'System',
        "recipient_count" integer NOT NULL DEFAULT 0,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_announcements_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_announcements_sender_id" FOREIGN KEY ("sender_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "user_notifications" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "user_id" uuid NOT NULL,
        "announcement_id" uuid,
        "category" character varying(64) NOT NULL DEFAULT 'announcement',
        "title" character varying(120) NOT NULL,
        "content" text NOT NULL,
        "link_url" character varying(255),
        "sender_name" character varying(64) NOT NULL DEFAULT 'System',
        "is_read" boolean NOT NULL DEFAULT false,
        "read_at" TIMESTAMP WITH TIME ZONE,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_user_notifications_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_user_notifications_user_id" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_user_notifications_announcement_id" FOREIGN KEY ("announcement_id") REFERENCES "announcements"("id") ON DELETE CASCADE ON UPDATE NO ACTION
      )
    `);

    await queryRunner.query(`
      CREATE INDEX "IDX_user_notifications_user_read_created"
      ON "user_notifications" ("user_id", "is_read", "created_at" DESC)
    `);

    await queryRunner.query(`
      CREATE INDEX "IDX_user_notifications_announcement_id"
      ON "user_notifications" ("announcement_id")
    `);

    // Seed 1 welcome announcement and deliver it to all currently active users.
    await queryRunner.query(`
      WITH active_users AS (
        SELECT "id" FROM "users" WHERE "enabled" = true
      ),
      inserted_announcement AS (
        INSERT INTO "announcements" ("title", "content", "category", "target_scope", "target_ids", "link_url", "sender_name", "recipient_count")
        SELECT
          '欢迎使用站内通知中心',
          '站内通知中心已上线，支持接收系统公告、安全提醒与版本更新通知。超级管理员可在「系统管理 -> 公告管理」中向全员、指定角色或指定用户发布公告。',
          'announcement',
          'all',
          '[]'::jsonb,
          '/notifications',
          'System',
          (SELECT COUNT(*)::int FROM active_users)
        WHERE EXISTS (SELECT 1 FROM active_users)
        RETURNING "id", "title", "content", "category", "link_url", "sender_name"
      )
      INSERT INTO "user_notifications" ("user_id", "announcement_id", "category", "title", "content", "link_url", "sender_name", "is_read")
      SELECT u."id", a."id", a."category", a."title", a."content", a."link_url", a."sender_name", false
      FROM active_users u
      CROSS JOIN inserted_announcement a
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "IDX_user_notifications_announcement_id"`,
    );
    await queryRunner.query(
      `DROP INDEX "IDX_user_notifications_user_read_created"`,
    );
    await queryRunner.query(`DROP TABLE "user_notifications"`);
    await queryRunner.query(`DROP TABLE "announcements"`);
  }
}

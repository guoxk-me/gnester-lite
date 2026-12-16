import type { MigrationInterface, QueryRunner } from 'typeorm';
export class ResourceTasks1765000000000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    // AI modified: share URL matching between usage counts and locks, including copied links.
    await runner.query(`CREATE FUNCTION resource_file_id(text) RETURNS uuid LANGUAGE sql IMMUTABLE STRICT AS $$
 SELECT substring(lower(split_part(split_part($1,'?',1),'#',1))
 FROM '^(?:https?://[^/?#]+)?/api/files/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/content$')::uuid
 $$`);
    await runner.query(`CREATE VIEW resource_references AS
 SELECT f.id AS file_id, 'avatar'::text AS kind,u.id::text AS source_id,u.display_name AS label FROM users u JOIN stored_files f ON f.id=resource_file_id(u.avatar_url)
 UNION ALL SELECT f.id,'logo','site','' FROM system_settings s JOIN stored_files f ON f.id=resource_file_id(s.value_json->>'logoUrl') WHERE s.key='site'`);
    await runner.query(`CREATE FUNCTION lock_resource_reference() RETURNS trigger LANGUAGE plpgsql AS $$
 DECLARE referenced uuid;
 BEGIN
 IF TG_TABLE_NAME='users' THEN referenced:=resource_file_id(NEW.avatar_url);
 ELSIF NEW.key='site' THEN referenced:=resource_file_id(NEW.value_json->>'logoUrl'); END IF;
 IF referenced IS NOT NULL THEN
 PERFORM 1 FROM stored_files WHERE id=referenced FOR KEY SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Referenced file no longer exists' USING ERRCODE='23503'; END IF;
 END IF; RETURN NEW;
 END $$`);
    await runner.query(
      'CREATE TRIGGER guard_avatar BEFORE INSERT OR UPDATE OF avatar_url ON users FOR EACH ROW EXECUTE FUNCTION lock_resource_reference()',
    );
    await runner.query(
      'CREATE TRIGGER guard_logo BEFORE INSERT OR UPDATE OF value_json ON system_settings FOR EACH ROW EXECUTE FUNCTION lock_resource_reference()',
    );
    await runner.query(
      `CREATE TABLE background_tasks(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, status varchar(20) NOT NULL, run_id uuid, progress int NOT NULL DEFAULT 0, allowed_ids uuid[], output jsonb, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now())`,
    );
    await runner.query(
      "CREATE UNIQUE INDEX task_active_owner ON background_tasks(owner_id) WHERE status IN ('queued','running')",
    );
    await runner.query(
      'CREATE INDEX task_owner_time ON background_tasks(owner_id,created_at DESC)',
    );
  }
  async down(runner: QueryRunner) {
    await runner.query('DROP TABLE background_tasks');
    await runner.query('DROP TRIGGER guard_avatar ON users');
    await runner.query('DROP TRIGGER guard_logo ON system_settings');
    await runner.query('DROP FUNCTION lock_resource_reference()');
    await runner.query('DROP VIEW resource_references');
    await runner.query('DROP FUNCTION resource_file_id(text)');
  }
}

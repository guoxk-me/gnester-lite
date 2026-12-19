import type { MigrationInterface, QueryRunner } from 'typeorm';

export class GuardSiteLogoReferences1765050000000 implements MigrationInterface {
  // AI modified: keep the view and the row lock on the same set of HTTP paths.
  private async installReferenceRules(runner: QueryRunner, isUpgrade: boolean) {
    await runner.query(`CREATE OR REPLACE FUNCTION resource_file_id(text) RETURNS uuid
      LANGUAGE sql IMMUTABLE STRICT AS $$
      SELECT substring(lower(split_part(split_part($1,'?',1),'#',1))
        FROM '^(?:https?://[^/?#]+)?/api/files/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/content${isUpgrade ? '/?' : ''}$')::uuid
      $$`);
    await runner.query(`CREATE OR REPLACE VIEW resource_references AS
      SELECT f.id AS file_id, 'avatar'::text AS kind, u.id::text AS source_id, u.display_name AS label
      FROM users u JOIN stored_files f ON f.id=resource_file_id(u.avatar_url)
      UNION ALL
      SELECT f.id, 'logo', 'site', ''
      FROM system_settings s JOIN stored_files f ON f.id=resource_file_id(s.value_json->>'logoUrl')
      WHERE s.key='site' ${isUpgrade ? 'AND NOT s.is_external_logo' : ''}`);
  }

  async up(runner: QueryRunner) {
    // Existing copied links have no recorded site host. Keep them protected on upgrade.
    await runner.query(
      'ALTER TABLE system_settings ADD COLUMN is_external_logo boolean NOT NULL DEFAULT false',
    );
    await this.installReferenceRules(runner, true);
    await runner.query('DROP TRIGGER guard_logo ON system_settings');
    // A BEFORE INSERT trigger also fires on the insert attempt of an upsert, before OLD is available.
    await runner.query(`CREATE TRIGGER guard_logo AFTER INSERT ON system_settings
      FOR EACH ROW WHEN (NEW.key='site' AND NOT NEW.is_external_logo)
      EXECUTE FUNCTION lock_resource_reference()`);
    await runner.query(`CREATE TRIGGER guard_logo_change AFTER UPDATE OF value_json, is_external_logo ON system_settings
      FOR EACH ROW WHEN (NEW.key='site' AND NOT NEW.is_external_logo AND
        (OLD.is_external_logo OR OLD.value_json->>'logoUrl' IS DISTINCT FROM NEW.value_json->>'logoUrl'))
      EXECUTE FUNCTION lock_resource_reference()`);
  }

  async down(runner: QueryRunner) {
    await runner.query('DROP TRIGGER guard_logo_change ON system_settings');
    await runner.query('DROP TRIGGER guard_logo ON system_settings');
    await this.installReferenceRules(runner, false);
    await runner.query(
      'ALTER TABLE system_settings DROP COLUMN is_external_logo',
    );
    await runner.query(`CREATE TRIGGER guard_logo BEFORE INSERT OR UPDATE OF value_json ON system_settings
      FOR EACH ROW EXECUTE FUNCTION lock_resource_reference()`);
  }
}

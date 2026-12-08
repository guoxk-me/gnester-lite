import { Inject, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { SystemSettingEntity } from './system-setting.entity.js';
import {
  applySettingsChanges,
  settingsGroups,
  siteDefaults,
  securityDefaults,
  validateSettings,
  type SystemSettingsBundle,
} from './settings.types.js';

@Injectable()
export class SettingsService {
  constructor(@Inject(DataSource) private readonly database: DataSource) {}
  async readGroup<K extends keyof SystemSettingsBundle>(
    key: K,
    defaults: SystemSettingsBundle[K],
  ) {
    const row = await this.database
      .getRepository(SystemSettingEntity)
      .findOneBy(key === 'site' ? { key, isPublic: true } : { key });
    // AI modified: a new installation needs no seed rows; newer defaults also cover older records.
    return {
      ...defaults,
      ...(row?.valueJson as Partial<SystemSettingsBundle[K]> | undefined),
    };
  }
  async read(defaults: SystemSettingsBundle, manager = this.database.manager) {
    // AI modified: read all groups in one PostgreSQL snapshot so concurrent saves cannot mix revisions.
    const settings = structuredClone(defaults);
    for (const row of await manager.getRepository(SystemSettingEntity).find()) {
      if (row.key === 'site' || row.key === 'security' || row.key === 'upload')
        Object.assign(settings[row.key], row.valueJson);
    }
    settings.upload.maxFileSizeMb = Math.min(
      settings.upload.maxFileSizeMb,
      defaults.upload.maxFileSizeMb,
    );
    return settings;
  }
  publicSite() {
    return this.readGroup('site', siteDefaults);
  }
  security() {
    return this.readGroup('security', securityDefaults);
  }
  async save(
    input: unknown,
    defaults: SystemSettingsBundle,
    userId: string,
    manager: EntityManager,
    partial = false,
  ) {
    // AI modified: older clients omit watermark fields; serialize saves so they retain the latest policy.
    await manager.query(
      "SELECT pg_advisory_xact_lock(hashtextextended('gnester.settings', 0))",
    );
    const current = await this.read(defaults, manager);
    // AI modified: keep the last editor and timestamp of untouched settings groups.
    const groups = partial
      ? applySettingsChanges(input, current)
      : settingsGroups;
    const settings = validateSettings(partial ? current : input, {
      ...defaults,
      site: current.site,
    });
    await manager.upsert(
      SystemSettingEntity,
      groups.map((key) => ({
        key,
        group: key,
        valueJson: settings[key],
        isPublic: key === 'site',
        updatedBy: userId,
      })),
      ['key'],
    );
    return settings;
  }
}

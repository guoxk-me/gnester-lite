import { Inject, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { SystemSettingEntity } from './system-setting.entity.js';
import {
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
  async read(defaults: SystemSettingsBundle) {
    // AI modified: read all groups in one PostgreSQL snapshot so concurrent saves cannot mix revisions.
    const settings = structuredClone(defaults);
    for (const row of await this.database
      .getRepository(SystemSettingEntity)
      .find()) {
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
  ) {
    // AI modified: older clients omit watermark fields; serialize saves so they retain the latest policy.
    await manager.query(
      "SELECT pg_advisory_xact_lock(hashtextextended('gnester.settings', 0))",
    );
    const site = await manager.findOneBy(SystemSettingEntity, { key: 'site' });
    const settings = validateSettings(input, {
      ...defaults,
      site: {
        ...defaults.site,
        ...(site?.valueJson as Partial<typeof siteDefaults>),
      },
    });
    await manager.upsert(
      SystemSettingEntity,
      Object.entries(settings).map(([key, valueJson]) => ({
        key,
        group: key,
        valueJson,
        isPublic: key === 'site',
        updatedBy: userId,
      })),
      ['key'],
    );
    return settings;
  }
}

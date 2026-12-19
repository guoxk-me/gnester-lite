import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';
import { AppError } from '../../common/app-error.js';
import { isPostgresError } from '../../common/postgres-error.js';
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
  constructor(
    @InjectRepository(SystemSettingEntity)
    private readonly settings: Repository<SystemSettingEntity>,
  ) {}

  async readGroup<K extends keyof SystemSettingsBundle>(
    key: K,
    defaults: SystemSettingsBundle[K],
  ) {
    const row = await this.settings.findOneBy(
      key === 'site' ? { key, isPublic: true } : { key },
    );
    // AI modified: a new installation needs no seed rows; newer defaults also cover older records.
    return {
      ...defaults,
      ...(row?.valueJson as Partial<SystemSettingsBundle[K]> | undefined),
    };
  }
  async read(defaults: SystemSettingsBundle, manager?: EntityManager) {
    // AI modified: read all groups in one PostgreSQL snapshot so concurrent saves cannot mix revisions.
    const settings = structuredClone(defaults);
    const repository =
      manager?.getRepository(SystemSettingEntity) ?? this.settings;
    for (const row of await repository.find()) {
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
    siteHost?: string,
  ) {
    // AI modified: older clients omit watermark fields; serialize saves so they retain the latest policy.
    await manager.query(
      "SELECT pg_advisory_xact_lock(hashtextextended('gnester.settings', 0))",
    );
    const current = await this.read(defaults, manager);
    const previousLogo = current.site.logoUrl;
    // AI modified: keep the last editor and timestamp of untouched settings groups.
    const groups = partial
      ? applySettingsChanges(input, current)
      : settingsGroups;
    const settings = validateSettings(partial ? current : input, {
      ...defaults,
      site: current.site,
    });
    // AI modified: only a new URL can change ownership. Unrelated edits may arrive through another host.
    const logo = settings.site.logoUrl;
    const hasLogoChanged = previousLogo !== logo;
    let isExternalLogo = false;
    if (hasLogoChanged && /^https:\/\//i.test(logo) && siteHost) {
      try {
        isExternalLogo =
          new URL(logo).host !== new URL('https://' + siteHost).host;
      } catch {
        throw AppError.validation('系统参数无效：logoUrl', {
          logoUrl: '请填写有效的 Logo 地址',
        });
      }
    }
    try {
      await manager.upsert(
        SystemSettingEntity,
        groups.map((key) => ({
          key,
          group: key,
          valueJson: settings[key],
          isPublic: key === 'site',
          ...(key === 'site' && hasLogoChanged && { isExternalLogo }),
          updatedBy: userId,
        })),
        ['key'],
      );
    } catch (error) {
      // A concurrent delete can win the file lock even after URL validation.
      if (hasLogoChanged && isPostgresError(error, 'foreignKeyViolation')) {
        throw AppError.validation('系统参数无效：logoUrl', {
          logoUrl: 'Logo 文件不存在，请重新选择',
        });
      }
      throw error;
    }
    return settings;
  }
}

import { Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { siteDefaults, securityDefaults } from '../settings/settings.types.js';
import type { AuthenticatedPrincipal } from './identity.types.js';
import { FilesAdminService } from './files-admin.service.js';

// AI modified: keep file references and the settings audit in one transaction.
@Injectable()
export class SettingsAdminService {
  constructor(
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(FilesAdminService) private readonly fileAdmin: FilesAdminService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(DataSource) private readonly dataSource: DataSource,
  ) {}

  private settingsDefaults() {
    return {
      site: siteDefaults,
      security: securityDefaults,
      upload: this.fileAdmin.defaultUploadPolicy(),
    };
  }

  async publicSite() {
    const [site, upload] = await Promise.all([
      this.settings.publicSite(),
      this.fileAdmin.uploadPolicy(),
    ]);
    // AI modified: the file picker reads only the effective, non-secret upload limits.
    return { ...site, upload };
  }

  async systemSettings() {
    const defaults = this.settingsDefaults();
    return { settings: await this.settings.read(defaults), defaults };
  }

  async saveSettings(
    input: unknown,
    principal: AuthenticatedPrincipal,
    partial = false,
    siteHost?: string,
  ) {
    const defaults = this.settingsDefaults();
    return this.dataSource.transaction(async (manager) => {
      const settings = await this.settings.save(
        input,
        defaults,
        principal.user.id,
        manager,
        partial,
        siteHost,
      );
      await this.audit.record(
        {
          actorUserId: principal.user.id,
          actorUsername: principal.user.username,
          action: 'settings.update',
          status: 'success',
          targetType: 'settings',
        },
        manager,
      );
      return { settings, defaults };
    });
  }
}

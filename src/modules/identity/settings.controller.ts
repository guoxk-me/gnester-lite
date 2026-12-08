import { ApiData } from '../../openapi/admin-response.js';
import {
  PublicSettingsDto,
  SettingsBundleDto,
  SettingsDto,
  SettingsChangesDto,
} from '../../openapi/governance.dto.js';
import {
  Body,
  Controller,
  Get,
  Inject,
  Patch,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBody, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Public, RequirePermission } from '../../common/auth-decorators.js';
import { GovernanceService } from './governance.service.js';
import { CurrentPrincipal } from './identity-param.decorators.js';
import type { AuthenticatedPrincipal } from './identity.types.js';
import type { SystemSettingsBundle } from '../settings/settings.types.js';

// AI modified: older clients strictly validate all three settings responses, including defaults.
const legacySite = { watermarkEnabled: undefined, watermarkText: undefined };
@ApiTags('settings')
@ApiQuery({
  name: 'include',
  required: false,
  enum: ['watermark'],
  description: 'Opt in to workspace watermark settings.',
})
@Controller('api/settings')
export class SettingsController {
  constructor(
    @Inject(GovernanceService) private readonly governance: GovernanceService,
  ) {}
  @ApiOperation({ security: [] })
  @Public()
  @Get('public')
  @ApiData(PublicSettingsDto)
  async publicSite(@Query('include') include?: string) {
    const site = await this.governance.publicSite();
    return {
      data: include === 'watermark' ? site : { ...site, ...legacySite },
    };
  }
  @RequirePermission('manage', 'Setting')
  @Get()
  @ApiData(SettingsBundleDto)
  async all(@Query('include') include?: string) {
    return this.settingsResponse(
      await this.governance.systemSettings(),
      include,
    );
  }
  @RequirePermission('manage', 'Setting')
  @Put()
  @ApiData(SettingsBundleDto)
  @ApiBody({ type: SettingsDto })
  async save(
    @Body() body: unknown,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query('include') include?: string,
  ) {
    return this.settingsResponse(
      await this.governance.saveSettings(body, principal),
      include,
    );
  }

  // AI modified: partial saves preserve unrelated edits from other administrators.
  @RequirePermission('manage', 'Setting')
  @Patch()
  @ApiData(SettingsBundleDto)
  @ApiBody({ type: SettingsChangesDto })
  async edit(
    @Body() body: unknown,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query('include') include?: string,
  ) {
    return this.settingsResponse(
      await this.governance.saveSettings(body, principal, true),
      include,
    );
  }

  private settingsResponse(
    bundle: { settings: SystemSettingsBundle; defaults: SystemSettingsBundle },
    include?: string,
  ) {
    if (include === 'watermark') return { data: bundle };
    const { settings, defaults } = bundle;
    return {
      data: {
        settings: { ...settings, site: { ...settings.site, ...legacySite } },
        defaults: { ...defaults, site: { ...defaults.site, ...legacySite } },
      },
    };
  }
}

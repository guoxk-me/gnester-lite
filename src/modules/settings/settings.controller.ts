import { ApiData } from '../../openapi/admin-response.js';
import {
  PublicSettingsDto,
  SettingsBundleDto,
  SettingsDto,
  SettingsChangesDto,
} from './settings.dto.js';
import {
  Body,
  Controller,
  Get,
  Inject,
  Patch,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBody, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Public, RequirePermission } from '../../common/auth-decorators.js';
import { SettingsAdminService } from '../identity/settings-admin.service.js';
import { CurrentPrincipal } from '../identity/identity-param.decorators.js';
import type {
  AuthenticatedPrincipal,
  AuthenticatedRequest,
} from '../identity/identity.types.js';
import type { SystemSettingsBundle } from './settings.types.js';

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
    @Inject(SettingsAdminService)
    private readonly settingsAdmin: SettingsAdminService,
  ) {}
  @ApiOperation({ security: [] })
  @Public()
  @Get('public')
  @ApiData(PublicSettingsDto)
  async publicSite(@Query('include') include?: string) {
    const site = await this.settingsAdmin.publicSite();
    return {
      data: include === 'watermark' ? site : { ...site, ...legacySite },
    };
  }
  @RequirePermission('manage', 'Setting')
  @Get()
  @ApiData(SettingsBundleDto)
  async all(@Query('include') include?: string) {
    return this.settingsResponse(
      await this.settingsAdmin.systemSettings(),
      include,
    );
  }
  @RequirePermission('manage', 'Setting')
  @Put()
  @ApiData(SettingsBundleDto)
  @ApiBody({ type: SettingsDto })
  async save(
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query('include') include?: string,
  ) {
    return this.settingsResponse(
      await this.settingsAdmin.saveSettings(
        body,
        principal,
        false,
        request.get('host'),
      ),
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
    @Req() request: AuthenticatedRequest,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query('include') include?: string,
  ) {
    return this.settingsResponse(
      await this.settingsAdmin.saveSettings(
        body,
        principal,
        true,
        request.get('host'),
      ),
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

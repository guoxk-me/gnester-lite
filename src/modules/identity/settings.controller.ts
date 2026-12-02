import { ApiData } from '../../openapi/admin-response.js';
import {
  PublicSettingsDto,
  SettingsBundleDto,
  SettingsDto,
} from '../../openapi/governance.dto.js';
import { Body, Controller, Get, Inject, Put, Req } from '@nestjs/common';
import { ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public, RequirePermission } from '../../common/auth-decorators.js';
import { GovernanceService } from './governance.service.js';
import type { AuthenticatedRequest } from './identity.types.js';
@ApiTags('settings')
@Controller('api/settings')
export class SettingsController {
  constructor(
    @Inject(GovernanceService) private readonly governance: GovernanceService,
  ) {}
  @ApiOperation({ security: [] })
  @Public()
  @Get('public')
  @ApiData(PublicSettingsDto)
  async publicSite() {
    return { data: await this.governance.publicSite() };
  }
  @RequirePermission('manage', 'Setting')
  @Get()
  @ApiData(SettingsBundleDto)
  async all() {
    return { data: await this.governance.systemSettings() };
  }
  @RequirePermission('manage', 'Setting')
  @Put()
  @ApiData(SettingsBundleDto)
  @ApiBody({ type: SettingsDto })
  async save(@Body() body: unknown, @Req() request: AuthenticatedRequest) {
    return {
      data: await this.governance.saveSettings(body, request.principal!),
    };
  }
}

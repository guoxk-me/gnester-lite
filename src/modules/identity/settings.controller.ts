import { Body, Controller, Get, Inject, Put, Req } from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { Public, RequirePermission } from '../../common/auth-decorators.js';
import { IdentityService } from './identity.service.js';
import type { AuthenticatedRequest } from './identity.types.js';
@ApiTags('settings')
@Controller('api/settings')
export class SettingsController {
  constructor(
    @Inject(IdentityService) private readonly identity: IdentityService,
  ) {}
  @ApiOperation({ security: [] }) @Public() @Get('public') async publicSite() {
    return { data: await this.identity.publicSite() };
  }
  @RequirePermission('manage', 'Setting') @Get() async all() {
    return { data: await this.identity.systemSettings() };
  }
  @RequirePermission('manage', 'Setting') @Put() async save(
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest,
  ) {
    return { data: await this.identity.saveSettings(body, request.principal!) };
  }
}

import { Controller, Get, Inject, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AppError } from '../../common/app-error.js';
import { IdentityService } from './identity.service.js';
import type { AuthenticatedRequest } from './identity.types.js';
@ApiTags('dashboard')
@Controller('api/dashboard')
export class DashboardController {
  constructor(
    @Inject(IdentityService) private readonly identity: IdentityService,
  ) {}
  @Get('overview') async overview(
    @Query('days') days: string | undefined,
    @Req() request: AuthenticatedRequest,
  ) {
    if (days !== undefined && days !== '7' && days !== '30')
      throw new AppError({
        status: 400,
        code: 'VALIDATION_FAILED',
        message: '统计周期必须是 7 或 30 天',
      });
    return {
      data: await this.identity.dashboardOverview(
        request.principal!,
        days === '30' ? 30 : 7,
      ),
    };
  }
}

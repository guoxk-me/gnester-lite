import { ERROR_CODES } from '../../common/error-codes.js';
import { ApiData } from '../../openapi/admin-response.js';
import { DashboardDto } from '../../openapi/governance.dto.js';
import { Controller, Get, Inject, Query } from '@nestjs/common';
import { ApiQuery, ApiTags } from '@nestjs/swagger';
import { AppError } from '../../common/app-error.js';
import { GovernanceService } from './governance.service.js';
import { CurrentPrincipal } from './identity-param.decorators.js';
import type { AuthenticatedPrincipal } from './identity.types.js';
@ApiTags('dashboard')
@Controller('api/dashboard')
export class DashboardController {
  constructor(
    @Inject(GovernanceService) private readonly governance: GovernanceService,
  ) {}
  @Get('overview')
  @ApiData(DashboardDto)
  @ApiQuery({ name: 'days', required: false, enum: ['7', '30'] })
  async overview(
    @Query('days') days: string | undefined,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    if (days !== undefined && days !== '7' && days !== '30')
      throw new AppError({
        status: 400,
        code: ERROR_CODES.VALIDATION_FAILED,
        message: '统计周期必须是 7 或 30 天',
      });
    return {
      data: await this.governance.dashboardOverview(
        principal,
        days === '30' ? 30 : 7,
      ),
    };
  }
}

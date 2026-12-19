import { ApiData } from '../../openapi/admin-response.js';
import { DashboardDto } from './dashboard.dto.js';
import { Controller, Get, Inject, Query } from '@nestjs/common';
import { ApiQuery, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { schemaPipe } from '../../common/schema-validation.pipe.js';
import { DashboardService } from '../identity/dashboard.service.js';
import { CurrentPrincipal } from '../identity/identity-param.decorators.js';
import type { AuthenticatedPrincipal } from '../identity/identity.types.js';

// AI modified: Swagger and validation share the allowed reporting periods.
const periods = ['7', '30'] as const;
const daysSchema = z
  .enum(periods, { error: '统计周期必须是 7 或 30 天' })
  .optional()
  .transform((days) => (days === '30' ? 30 : 7));

@ApiTags('dashboard')
@Controller('api/dashboard')
export class DashboardController {
  constructor(
    @Inject(DashboardService) private readonly dashboard: DashboardService,
  ) {}
  @Get('overview')
  @ApiData(DashboardDto)
  @ApiQuery({ name: 'days', required: false, enum: periods })
  async overview(
    @Query('days', schemaPipe(daysSchema)) days: z.infer<typeof daysSchema>,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    return { data: await this.dashboard.dashboardOverview(principal, days) };
  }
}

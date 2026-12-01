import {
  ApiOperation,
  ApiTags,
  ApiOkResponse,
  ApiServiceUnavailableResponse,
} from '@nestjs/swagger';
import {
  HealthyProbeDto,
  UnavailableProbeDto,
} from '../openapi/openapi.dto.js';
import { Controller, Get, Inject, SetMetadata } from '@nestjs/common';
import type { Response } from 'express';
import { Res } from '@nestjs/common';
import { HealthService } from './health.service.js';

// AI modified: only these minimal probes are explicitly public when authentication is introduced.
@SetMetadata('isPublic', true)
@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(@Inject(HealthService) private readonly health: HealthService) {}
  @ApiOperation({ security: [] })
  @ApiOkResponse({ type: HealthyProbeDto })
  @Get('live')
  live(): { status: 'ok' } {
    return { status: 'ok' };
  }

  @ApiOperation({ security: [] })
  @ApiOkResponse({ type: HealthyProbeDto })
  @ApiServiceUnavailableResponse({ type: UnavailableProbeDto })
  @Get('ready')
  async ready(
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ status: 'ok' | 'unavailable' }> {
    const isReady = await this.health.isReady();
    response.status(isReady ? 200 : 503);
    return { status: isReady ? 'ok' : 'unavailable' };
  }
}

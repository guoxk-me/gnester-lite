import { Controller, Get, Inject } from '@nestjs/common';
import {
  ApiTags,
  ApiUnauthorizedResponse,
  ApiForbiddenResponse,
  ApiConflictResponse,
} from '@nestjs/swagger';
import {
  SuperAdminOnly,
  SkipSessionActivity,
} from '../../common/auth-decorators.js';
import { ApiData } from '../../openapi/admin-response.js';
import { AppErrorResponseDto } from '../../openapi/error.dto.js';
import { SystemMonitorDto } from './system-monitor.dto.js';
import { SystemMonitorService } from '../identity/system-monitor.service.js';

@ApiTags('system')
@Controller('api/system')
export class SystemMonitorController {
  constructor(
    @Inject(SystemMonitorService)
    private readonly monitor: SystemMonitorService,
  ) {}

  // AI modified: automatic monitoring must not extend the administrator's idle timeout.
  @Get('monitor')
  @SuperAdminOnly()
  @SkipSessionActivity()
  @ApiData(SystemMonitorDto)
  @ApiUnauthorizedResponse({ type: AppErrorResponseDto })
  @ApiForbiddenResponse({ type: AppErrorResponseDto })
  @ApiConflictResponse({ type: AppErrorResponseDto })
  async snapshot() {
    return { data: await this.monitor.systemMonitor() };
  }
}

import { Controller, Get, Inject } from '@nestjs/common';
import { getConfigToken } from '@nestjs/config';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { SkipSessionActivity } from './common/auth-decorators.js';
import type { AiConfiguration } from './config/ai.config.js';

// AI modified: authenticated clients can discover the switch without loading the optional gateway.
@ApiTags('ai')
@Controller('api/ai')
export class AiStatusController {
  constructor(
    @Inject(getConfigToken('ai')) private readonly ai: AiConfiguration,
  ) {}
  @Get('status')
  @SkipSessionActivity()
  @ApiOkResponse({
    schema: {
      type: 'object',
      properties: {
        data: {
          type: 'object',
          properties: {
            enabled: { type: 'boolean' },
            model: { type: 'string' },
          },
        },
      },
    },
  })
  status() {
    return {
      data: {
        enabled: this.ai.enabled,
        model: this.ai.enabled ? this.ai.model : '',
      },
    };
  }
}

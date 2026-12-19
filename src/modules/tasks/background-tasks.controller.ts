import {
  Controller,
  Get,
  Inject,
  Param,
  Post,
  StreamableFile,
} from '@nestjs/common';
import { ApiTags, ApiResponse } from '@nestjs/swagger';
import {
  RequirePermission,
  SkipSessionActivity,
} from '../../common/auth-decorators.js';
import { ParseUuidParamPipe } from '../../common/parse-uuid-param.pipe.js';
import { ApiData } from '../../openapi/admin-response.js';
import { BackgroundTasksService } from './background-tasks.service.js';
import { DataScopeService } from '../identity/data-scope.service.js';
import { CurrentPrincipal } from '../identity/identity-param.decorators.js';
import type { AuthenticatedPrincipal } from '../identity/identity.types.js';

const receipt = { type: 'object', properties: { id: { type: 'string' } } };
@ApiTags('tasks')
@RequirePermission('manage', 'File')
@Controller('api/tasks')
export class BackgroundTasksController {
  constructor(
    @Inject(BackgroundTasksService)
    private readonly tasks: BackgroundTasksService,
    @Inject(DataScopeService) private readonly scope: DataScopeService,
  ) {}
  @Get()
  @SkipSessionActivity()
  @ApiData(
    {
      type: 'object',
      properties: {
        id: { type: 'string' },
        status: { type: 'string' },
        progress: { type: 'number' },
        createdAt: { type: 'string' },
        updatedAt: { type: 'string' },
      },
    },
    200,
    'array',
  )
  async list(@CurrentPrincipal() actor: AuthenticatedPrincipal) {
    return { data: await this.tasks.list(actor.user.id) };
  }
  @Post('resource-export')
  @ApiData(receipt, 201)
  async create(@CurrentPrincipal() actor: AuthenticatedPrincipal) {
    return {
      data: await this.tasks.enqueue(
        actor.user.id,
        (await this.scope.resolveDataScope(actor)).userIds,
      ),
    };
  }
  @Post(':id/retry')
  @ApiData(receipt, 201)
  async retry(
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
    @Param('id', ParseUuidParamPipe) id: string,
  ) {
    return {
      data: await this.tasks.enqueue(
        actor.user.id,
        (await this.scope.resolveDataScope(actor)).userIds,
        id,
      ),
    };
  }
  @Post(':id/cancel')
  @ApiData(receipt, 201)
  async cancel(
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
    @Param('id', ParseUuidParamPipe) id: string,
  ) {
    return { data: await this.tasks.cancel(actor.user.id, id) };
  }
  @Get(':id/download')
  @ApiResponse({
    status: 200,
    content: {
      'application/octet-stream': {
        schema: { type: 'string', format: 'binary' },
      },
    },
  })
  async download(
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
    @Param('id', ParseUuidParamPipe) id: string,
  ) {
    const rows = await this.tasks.download(
      actor.user.id,
      id,
      (await this.scope.resolveDataScope(actor)).userIds,
    );
    return new StreamableFile(Buffer.from(JSON.stringify(rows)), {
      disposition: 'attachment; filename="resources.json"',
      type: 'application/octet-stream',
    });
  }
}

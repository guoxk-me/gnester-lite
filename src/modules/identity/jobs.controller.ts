import {
  Body,
  Controller,
  Get,
  Patch,
  Post,
  Param,
  Query,
  Req,
  Inject,
} from '@nestjs/common';
import { ApiTags, ApiQuery, ApiBody, ApiParam } from '@nestjs/swagger';
import { ParseUuidParamPipe } from '../../common/parse-uuid-param.pipe.js';
import { ApiData } from '../../openapi/admin-response.js';
import {
  ScheduledJobDto,
  ScheduledJobRunDto,
  UpdateJobDto,
} from '../../openapi/jobs.dto.js';
import {
  SuperAdminOnly,
  SkipSessionActivity,
} from '../../common/auth-decorators.js';
import {
  parsePagination,
  FieldValidator,
} from '../../common/request-parsers.js';
import { JobsService } from '../jobs/jobs.service.js';
import { runStatuses, type RunStatus } from '../jobs/jobs.types.js';
import { JobsAdminService } from './jobs-admin.service.js';
import type { AuthenticatedRequest } from './identity.types.js';

@SuperAdminOnly()
@ApiTags('jobs')
@Controller('api/jobs')
export class JobsController {
  constructor(
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(JobsAdminService) private readonly admin: JobsAdminService,
  ) {}
  @Get()
  @SkipSessionActivity()
  @ApiData(ScheduledJobDto, 200, 'array')
  async list() {
    return { data: await this.jobs.listJobs() };
  }
  @Patch(':id')
  @ApiParam({ name: 'id', type: String })
  @ApiBody({ type: UpdateJobDto })
  @ApiData(ScheduledJobDto)
  async update(
    @Param('id', ParseUuidParamPipe) id: string,
    @Body() input: unknown,
    @Req() req: AuthenticatedRequest,
  ) {
    return { data: await this.admin.update(id, input, req) };
  }
  @Post(':id/run')
  @ApiParam({ name: 'id', type: String })
  @ApiData(ScheduledJobRunDto, 201)
  async run(
    @Param('id', ParseUuidParamPipe) id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return { data: await this.admin.run(id, req) };
  }
  @Get(':id/runs')
  @SkipSessionActivity()
  @ApiData(ScheduledJobRunDto, 200, 'page')
  @ApiParam({ name: 'id', type: String })
  @ApiQuery({ name: 'status', required: false, enum: runStatuses })
  @ApiQuery({
    name: 'triggerType',
    required: false,
    enum: ['manual', 'schedule'],
  })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'pageSize', required: false, type: Number })
  async runs(
    @Param('id', ParseUuidParamPipe) id: string,
    @Query()
    query: {
      status?: RunStatus;
      triggerType?: 'manual' | 'schedule';
      page?: string;
      pageSize?: string;
    },
  ) {
    const validator = new FieldValidator();
    if (query.status !== undefined && !runStatuses.includes(query.status))
      validator.errors.status = 'Invalid status';
    if (
      query.triggerType !== undefined &&
      !['manual', 'schedule'].includes(query.triggerType)
    )
      validator.errors.triggerType = 'Invalid trigger';
    validator.assertValid('筛选条件无效');
    return {
      data: await this.jobs.listRuns(id, {
        ...parsePagination(query),
        status: query.status,
        triggerType: query.triggerType,
      }),
    };
  }
}

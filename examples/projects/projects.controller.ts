import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBody, ApiQuery, ApiTags } from '@nestjs/swagger';
import { RequirePermission } from '../../src/common/auth-decorators.js';
import { ParseUuidParamPipe } from '../../src/common/parse-uuid-param.pipe.js';
import {
  keywordPageSchema,
  type KeywordPage,
} from '../../src/common/request-fields.js';
import { schemaPipe } from '../../src/common/schema-validation.pipe.js';
import {
  ApiData,
  ApiDeleted,
  ApiPagination,
} from '../../src/openapi/admin-response.js';
import {
  CreateProjectDto,
  ProjectDto,
  UpdateProjectDto,
} from './projects.dto.js';
import {
  createProjectSchema,
  type CreateProjectInput,
  updateProjectSchema,
  type UpdateProjectInput,
} from './projects.schemas.js';
import { ProjectsService } from './projects.service.js';

// AI modified: this shared catalog uses one explicit grant for all five operations.
@ApiTags('projects')
@RequirePermission('manage', 'Project')
@Controller('api/projects')
export class ProjectsController {
  constructor(
    @Inject(ProjectsService) private readonly catalog: ProjectsService,
  ) {}

  @Get()
  @ApiPagination()
  @ApiQuery({ name: 'keyword', required: false, type: String })
  @ApiData(ProjectDto, 200, 'page')
  async list(@Query(schemaPipe(keywordPageSchema)) query: KeywordPage) {
    return { data: await this.catalog.list(query) };
  }

  @Get(':id')
  @ApiData(ProjectDto)
  async get(@Param('id', ParseUuidParamPipe) id: string) {
    return { data: await this.catalog.get(id) };
  }

  @Post()
  @ApiBody({ type: CreateProjectDto })
  @ApiData(ProjectDto, 201)
  async create(
    @Body(schemaPipe(createProjectSchema)) input: CreateProjectInput,
  ) {
    return { data: await this.catalog.create(input) };
  }

  @Patch(':id')
  @ApiBody({ type: UpdateProjectDto })
  @ApiData(ProjectDto)
  async update(
    @Param('id', ParseUuidParamPipe) id: string,
    @Body(schemaPipe(updateProjectSchema)) changes: UpdateProjectInput,
  ) {
    return { data: await this.catalog.update(id, changes) };
  }

  @Delete(':id')
  @ApiDeleted()
  async remove(@Param('id', ParseUuidParamPipe) id: string) {
    return { data: await this.catalog.remove(id) };
  }
}

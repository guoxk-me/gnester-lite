import { Controller, Delete, Get, Inject, Param, Query } from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { RequirePermission } from '../../common/auth-decorators.js';
import { ParseUuidParamPipe } from '../../common/parse-uuid-param.pipe.js';
import { schemaPipe } from '../../common/schema-validation.pipe.js';
import {
  ApiPagination,
  ApiData,
  ApiDeleted,
} from '../../openapi/admin-response.js';
import { FilesAdminService } from '../identity/files-admin.service.js';
import { CurrentPrincipal } from '../identity/identity-param.decorators.js';
import type { AuthenticatedPrincipal } from '../identity/identity.types.js';
import { StoredFileDto } from './files.dto.js';
import { fileListSchema, type FileListFilters } from './files.schemas.js';

// AI modified: management can be omitted without changing upload and content access or client operation IDs.
@RequirePermission('manage', 'File')
@ApiTags('files')
@Controller('api/files')
export class FileManagementController {
  constructor(
    @Inject(FilesAdminService) private readonly fileAdmin: FilesAdminService,
  ) {}

  @Get('summary')
  @ApiOperation({ summary: undefined, operationId: 'FilesController_summary' })
  @ApiData({
    type: 'object',
    properties: {
      total: { type: 'number' },
      bytes: { type: 'number' },
      unused: { type: 'number' },
    },
  })
  async summary(@CurrentPrincipal() actor: AuthenticatedPrincipal) {
    return { data: await this.fileAdmin.summary(actor) };
  }
  @Get(':id/references')
  @ApiOperation({
    summary: undefined,
    operationId: 'FilesController_references',
  })
  @ApiData({
    type: 'array',
    items: {
      type: 'object',
      properties: {
        kind: { type: 'string' },
        sourceId: { type: 'string' },
        label: { type: 'string' },
      },
    },
  })
  async references(
    @Param('id', ParseUuidParamPipe) id: string,
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
  ) {
    return { data: await this.fileAdmin.references(id, actor) };
  }
  @Get()
  @ApiOperation({ summary: undefined, operationId: 'FilesController_list' })
  @ApiData(StoredFileDto, 200, 'page')
  @ApiPagination()
  @ApiQuery({ name: 'mimePrefix', required: false, type: String })
  @ApiQuery({ name: 'category', required: false, type: String })
  @ApiQuery({ name: 'keyword', required: false, type: String })
  @ApiQuery({ name: 'id', required: false, type: String })
  @ApiQuery({ name: 'usage', required: false, type: String })
  @ApiQuery({ name: 'kind', required: false, type: String })
  async list(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query(schemaPipe(fileListSchema)) query: FileListFilters,
  ) {
    return { data: await this.fileAdmin.listStoredFiles(query, principal) };
  }

  @Delete(':id')
  @ApiOperation({ summary: undefined, operationId: 'FilesController_remove' })
  @ApiDeleted()
  async remove(
    @Param('id', ParseUuidParamPipe) id: string,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    await this.fileAdmin.deleteStoredFile(id, principal);
    return { data: { deleted: true } };
  }
}

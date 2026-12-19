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
import {
  ApiBody,
  ApiExtraModels,
  ApiQuery,
  ApiTags,
  getSchemaPath,
} from '@nestjs/swagger';
import { RequirePermission } from '../../common/auth-decorators.js';
import { ParseUuidParamPipe } from '../../common/parse-uuid-param.pipe.js';
import { schemaPipe } from '../../common/schema-validation.pipe.js';
import {
  ApiPagination,
  ApiData,
  ApiDeleted,
} from '../../openapi/admin-response.js';
import {
  CreateDictTypeDto,
  DictItemDto,
  DictOptionDto,
  DictTypeDto,
  UpdateDictTypeDto,
  WriteDictItemDto,
} from './dicts.dto.js';
import { DictsAdminService } from '../identity/dicts-admin.service.js';
import { DictsService } from './dicts.service.js';
import { CurrentPrincipal } from '../identity/identity-param.decorators.js';
import {
  dictItemFilters,
  type DictItemFilters,
  dictTypeFilters,
  type DictTypeFilters,
  patchDictItemSchema,
  type PatchDictItemPayload,
  type CreateDictTypePayload,
  createDictTypeSchema,
  type UpdateDictTypePayload,
  updateDictTypeSchema,
  type WriteDictItemPayload,
  writeDictItemSchema,
} from './dicts.schemas.js';
import type { AuthenticatedPrincipal } from '../identity/identity.types.js';

@ApiTags('dicts')
@Controller('api/dicts')
export class DictsController {
  constructor(
    // AI modified: reads stay local, writes that also record an audit use the coordinator.
    @Inject(DictsService) private readonly dictionaries: DictsService,
    @Inject(DictsAdminService) private readonly admin: DictsAdminService,
  ) {}

  // Authenticated users (not just super admins) can fetch enabled options for business forms.
  @Get('options/:code')
  @ApiData(DictOptionDto, 200, 'array')
  async options(@Param('code') code: string) {
    const records = await this.dictionaries.listEnabledOptionsByCode(code);
    return { data: records };
  }

  @RequirePermission('manage', 'Dict')
  @Get('types')
  @ApiData(DictTypeDto, 200, 'page')
  @ApiQuery({ name: 'enabledOnly', required: false, type: Boolean })
  @ApiQuery({ name: 'keyword', required: false, type: String })
  async listTypes(@Query(schemaPipe(dictTypeFilters)) query: DictTypeFilters) {
    return { data: await this.dictionaries.listTypes(query) };
  }

  @RequirePermission('manage', 'Dict')
  @Post('types')
  @ApiData(DictTypeDto, 201)
  @ApiBody({ type: CreateDictTypeDto })
  async createType(
    @Body(schemaPipe(createDictTypeSchema)) input: CreateDictTypePayload,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    const created = await this.admin.createDictType(input, principal);
    return { data: created };
  }

  @RequirePermission('manage', 'Dict')
  @Patch('types/:id')
  @ApiData(DictTypeDto)
  @ApiBody({ type: UpdateDictTypeDto })
  async updateType(
    @Param('id', ParseUuidParamPipe) id: string,
    @Body(schemaPipe(updateDictTypeSchema)) input: UpdateDictTypePayload,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    const updated = await this.admin.updateDictType(id, input, principal);
    return { data: updated };
  }

  @RequirePermission('manage', 'Dict')
  @Delete('types/:id')
  @ApiDeleted()
  async deleteType(
    @Param('id', ParseUuidParamPipe) id: string,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    await this.admin.deleteDictType(id, principal);
    return { data: { deleted: true } };
  }

  @RequirePermission('manage', 'Dict')
  @Get('types/:typeId/items')
  @ApiData(DictItemDto, 200, 'page')
  @ApiPagination()
  @ApiQuery({ name: 'enabledOnly', required: false, type: Boolean })
  @ApiQuery({ name: 'keyword', required: false, type: String })
  async listItems(
    @Param('typeId', ParseUuidParamPipe) typeId: string,
    @Query(schemaPipe(dictItemFilters)) query: DictItemFilters,
  ) {
    return {
      data: await this.dictionaries.listItems({ dictTypeId: typeId, ...query }),
    };
  }

  @RequirePermission('manage', 'Dict')
  @Post('types/:typeId/items')
  @ApiData(DictItemDto, 201)
  @ApiBody({ type: WriteDictItemDto })
  async createItem(
    @Param('typeId', ParseUuidParamPipe) typeId: string,
    @Body(schemaPipe(writeDictItemSchema)) input: WriteDictItemPayload,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    const created = await this.admin.createDictItem(
      { dictTypeId: typeId, ...input },
      principal,
    );
    return { data: created };
  }

  @RequirePermission('manage', 'Dict')
  @Patch('types/:typeId/items/:itemId')
  @ApiData(DictItemDto)
  @ApiExtraModels(WriteDictItemDto)
  @ApiBody({
    schema: {
      oneOf: [
        { $ref: getSchemaPath(WriteDictItemDto) },
        {
          type: 'object',
          required: ['sortOrder'],
          additionalProperties: false,
          properties: {
            sortOrder: { type: 'integer', minimum: -9999, maximum: 9999 },
          },
        },
      ],
    },
  })
  async updateItem(
    @Param('typeId', ParseUuidParamPipe) typeId: string,
    @Param('itemId', ParseUuidParamPipe) itemId: string,
    @Body(schemaPipe(patchDictItemSchema)) input: PatchDictItemPayload,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    const updated = await this.admin.updateDictItem(
      typeId,
      itemId,
      input,
      principal,
    );
    return { data: updated };
  }

  @RequirePermission('manage', 'Dict')
  @Delete('types/:typeId/items/:itemId')
  @ApiDeleted()
  async deleteItem(
    @Param('typeId', ParseUuidParamPipe) typeId: string,
    @Param('itemId', ParseUuidParamPipe) itemId: string,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    await this.admin.deleteDictItem(typeId, itemId, principal);
    return { data: { deleted: true } };
  }
}

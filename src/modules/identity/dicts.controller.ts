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
  parseBooleanFlag,
  parsePagination,
} from '../../common/request-parsers.js';
import { ApiData } from '../../openapi/admin-response.js';
import {
  CreateDictTypeDto,
  DictItemDto,
  DictOptionDto,
  DictTypeDto,
  ImportDictItemsDto,
  UpdateDictTypeDto,
  WriteDictItemDto,
} from '../../openapi/dicts.dto.js';
import { BatchImportReportDto } from '../../openapi/imports.dto.js';
import { DictsAdminService } from './dicts-admin.service.js';
import { CurrentPrincipal } from './identity-param.decorators.js';
import {
  patchDictItemSchema,
  type PatchDictItemPayload,
  type CreateDictTypePayload,
  createDictTypeSchema,
  type UpdateDictTypePayload,
  updateDictTypeSchema,
  type WriteDictItemPayload,
  writeDictItemSchema,
} from './identity.schemas.js';
import type { AuthenticatedPrincipal } from './identity.types.js';

@ApiTags('dicts')
@Controller('api/dicts')
export class DictsController {
  constructor(
    @Inject(DictsAdminService) private readonly dictionaries: DictsAdminService,
  ) {}

  // Authenticated users (not just super admins) can fetch enabled options for business forms.
  @Get('options/:code')
  @ApiData(DictOptionDto, 200, 'array')
  async options(@Param('code') code: string) {
    const records = await this.dictionaries.listDictOptionsByCode(code);
    return { data: records };
  }

  @RequirePermission('manage', 'Dict')
  @Get('types')
  @ApiData(DictTypeDto, 200, 'page')
  @ApiQuery({ name: 'keyword', required: false, type: String })
  @ApiQuery({ name: 'enabledOnly', required: false, type: Boolean })
  async listTypes(
    @Query('keyword') keyword?: string,
    @Query('enabledOnly') enabledOnly?: string,
  ) {
    const result = await this.dictionaries.listDictTypes({
      keyword,
      enabledOnly: parseBooleanFlag(enabledOnly),
    });
    return { data: result };
  }

  @RequirePermission('manage', 'Dict')
  @Post('types')
  @ApiData(DictTypeDto, 201)
  @ApiBody({ type: CreateDictTypeDto })
  async createType(
    @Body(schemaPipe(createDictTypeSchema)) input: CreateDictTypePayload,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    const created = await this.dictionaries.createDictType(input, principal);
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
    const updated = await this.dictionaries.updateDictType(
      id,
      input,
      principal,
    );
    return { data: updated };
  }

  @RequirePermission('manage', 'Dict')
  @Delete('types/:id')
  @ApiData({
    type: 'object',
    required: ['deleted'],
    properties: { deleted: { type: 'boolean' } },
  })
  async deleteType(
    @Param('id', ParseUuidParamPipe) id: string,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    await this.dictionaries.deleteDictType(id, principal);
    return { data: { deleted: true } };
  }

  @RequirePermission('manage', 'Dict')
  @Post('types/:typeId/items/import')
  @ApiData(BatchImportReportDto, 201)
  @ApiBody({ type: ImportDictItemsDto })
  async importItems(
    @Param('typeId', ParseUuidParamPipe) typeId: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    return {
      data: await this.dictionaries.importDictItems(typeId, body, principal),
    };
  }

  @RequirePermission('manage', 'Dict')
  @Get('types/:typeId/items')
  @ApiData(DictItemDto, 200, 'page')
  @ApiQuery({ name: 'keyword', required: false, type: String })
  @ApiQuery({ name: 'enabledOnly', required: false, type: Boolean })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'pageSize', required: false, type: Number })
  async listItems(
    @Param('typeId', ParseUuidParamPipe) typeId: string,
    @Query('keyword') keyword?: string,
    @Query('enabledOnly') enabledOnly?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    const result = await this.dictionaries.listDictItems({
      dictTypeId: typeId,
      keyword,
      enabledOnly: parseBooleanFlag(enabledOnly),
      ...parsePagination({ page, pageSize }, { defaultPageSize: 50 }),
    });
    return { data: result };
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
    const created = await this.dictionaries.createDictItem(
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
    const updated = await this.dictionaries.updateDictItem(
      typeId,
      itemId,
      input,
      principal,
    );
    return { data: updated };
  }

  @RequirePermission('manage', 'Dict')
  @Delete('types/:typeId/items/:itemId')
  @ApiData({
    type: 'object',
    required: ['deleted'],
    properties: { deleted: { type: 'boolean' } },
  })
  async deleteItem(
    @Param('typeId', ParseUuidParamPipe) typeId: string,
    @Param('itemId', ParseUuidParamPipe) itemId: string,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    await this.dictionaries.deleteDictItem(typeId, itemId, principal);
    return { data: { deleted: true } };
  }
}

import {
  asRecord,
  FieldValidator,
  parseBooleanFlag,
  parsePagination,
} from '../../common/request-parsers.js';
import { ERROR_CODES } from '../../common/error-codes.js';
import { ApiData } from '../../openapi/admin-response.js';
import { BatchImportReportDto } from '../../openapi/imports.dto.js';
import {
  CreateDictTypeDto,
  DictItemDto,
  DictOptionDto,
  DictTypeDto,
  ImportDictItemsDto,
  UpdateDictTypeDto,
  WriteDictItemDto,
} from '../../openapi/dicts.dto.js';
import { ApiBody, ApiQuery, ApiTags } from '@nestjs/swagger';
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
  Req,
} from '@nestjs/common';
import { AppError } from '../../common/app-error.js';
import { RequirePermission } from '../../common/auth-decorators.js';
import { DICT_COLORS, type DictColor } from '../dicts/dicts.types.js';
import { DictsAdminService } from './dicts-admin.service.js';
import type { AuthenticatedRequest } from './identity.types.js';

const COLOR_SET = new Set<string>(DICT_COLORS);

function parseColor(raw: unknown): DictColor {
  return typeof raw === 'string' && COLOR_SET.has(raw)
    ? (raw as DictColor)
    : 'default';
}

function parseSortOrder(raw: unknown): number {
  const value = Number(raw);
  if (!Number.isFinite(value)) return 0;
  return Math.max(-9999, Math.min(9999, Math.trunc(value)));
}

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
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest,
  ) {
    const input = asRecord(body);
    const code = typeof input.code === 'string' ? input.code.trim() : '';
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    const description =
      typeof input.description === 'string' ? input.description.trim() : '';
    const enabled = typeof input.enabled === 'boolean' ? input.enabled : true;

    const validation = new FieldValidator();
    if (!code || !/^[a-z][a-z0-9_-]{1,63}$/.test(code)) {
      validation.errors.code = '字典编码须以小写字母开头，长度 2-64 位';
    }
    if (!name || name.length > 64) {
      validation.errors.name = '字典名称不能为空且不超过 64 个字符';
    }
    validation.assertValid('字典类型参数校验未通过');

    const created = await this.dictionaries.createDictType(
      { code, name, description, enabled },
      request.principal!,
    );
    return { data: created };
  }

  @RequirePermission('manage', 'Dict')
  @Patch('types/:id')
  @ApiData(DictTypeDto)
  @ApiBody({ type: UpdateDictTypeDto })
  async updateType(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest,
  ) {
    const input = asRecord(body);
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    const description =
      typeof input.description === 'string' ? input.description.trim() : '';
    const enabled = typeof input.enabled === 'boolean' ? input.enabled : true;

    if (!name || name.length > 64) {
      throw new AppError({
        status: 400,
        code: ERROR_CODES.VALIDATION_FAILED,
        message: '字典名称不能为空且不超过 64 个字符',
        fieldErrors: { name: '字典名称不能为空且不超过 64 个字符' },
      });
    }

    const updated = await this.dictionaries.updateDictType(
      id,
      { name, description, enabled },
      request.principal!,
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
    @Param('id') id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    await this.dictionaries.deleteDictType(id, request.principal!);
    return { data: { deleted: true } };
  }

  @RequirePermission('manage', 'Dict')
  @Post('types/:typeId/items/import')
  @ApiData(BatchImportReportDto, 201)
  @ApiBody({ type: ImportDictItemsDto })
  async importItems(
    @Param('typeId') typeId: string,
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest,
  ) {
    return {
      data: await this.dictionaries.importDictItems(
        typeId,
        body,
        request.principal!,
      ),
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
    @Param('typeId') typeId: string,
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
    @Param('typeId') typeId: string,
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest,
  ) {
    const input = asRecord(body);
    const label = typeof input.label === 'string' ? input.label.trim() : '';
    const value = typeof input.value === 'string' ? input.value.trim() : '';
    const description =
      typeof input.description === 'string' ? input.description.trim() : '';
    const sortOrder = parseSortOrder(input.sortOrder);
    const color = parseColor(input.color);
    const enabled = typeof input.enabled === 'boolean' ? input.enabled : true;

    const validation = new FieldValidator();
    if (!label || label.length > 64) {
      validation.errors.label = '标签不能为空且不超过 64 个字符';
    }
    if (!value || value.length > 64) {
      validation.errors.value = '键值不能为空且不超过 64 个字符';
    }
    validation.assertValid('字典项参数校验未通过');

    const created = await this.dictionaries.createDictItem(
      {
        dictTypeId: typeId,
        label,
        value,
        sortOrder,
        color,
        enabled,
        description,
      },
      request.principal!,
    );
    return { data: created };
  }

  @RequirePermission('manage', 'Dict')
  @Patch('types/:typeId/items/:itemId')
  @ApiData(DictItemDto)
  @ApiBody({ type: WriteDictItemDto })
  async updateItem(
    @Param('typeId') typeId: string,
    @Param('itemId') itemId: string,
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest,
  ) {
    const input = asRecord(body);
    const label = typeof input.label === 'string' ? input.label.trim() : '';
    const value = typeof input.value === 'string' ? input.value.trim() : '';
    const description =
      typeof input.description === 'string' ? input.description.trim() : '';
    const sortOrder = parseSortOrder(input.sortOrder);
    const color = parseColor(input.color);
    const enabled = typeof input.enabled === 'boolean' ? input.enabled : true;

    const validation = new FieldValidator();
    if (!label || label.length > 64) {
      validation.errors.label = '标签不能为空且不超过 64 个字符';
    }
    if (!value || value.length > 64) {
      validation.errors.value = '键值不能为空且不超过 64 个字符';
    }
    validation.assertValid('字典项参数校验未通过');

    const updated = await this.dictionaries.updateDictItem(
      typeId,
      itemId,
      { label, value, sortOrder, color, enabled, description },
      request.principal!,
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
    @Param('typeId') typeId: string,
    @Param('itemId') itemId: string,
    @Req() request: AuthenticatedRequest,
  ) {
    await this.dictionaries.deleteDictItem(typeId, itemId, request.principal!);
    return { data: { deleted: true } };
  }
}

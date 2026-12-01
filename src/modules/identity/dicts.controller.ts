import { ApiTags } from '@nestjs/swagger';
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
import { IdentityService } from './identity.service.js';
import type { AuthenticatedRequest } from './identity.types.js';

const COLOR_SET = new Set<string>(DICT_COLORS);

function parsePositiveInt(
  raw: string | undefined,
  fallback: number,
  max: number,
): number {
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1) return fallback;
  return Math.min(parsed, max);
}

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
    @Inject(IdentityService) private readonly identity: IdentityService,
  ) {}

  // Authenticated users (not just super admins) can fetch enabled options for business forms.
  @Get('options/:code')
  async options(@Param('code') code: string) {
    const records = await this.identity.listDictOptionsByCode(code);
    return { data: records };
  }

  @RequirePermission('manage', 'Dict')
  @Get('types')
  async listTypes(
    @Query('keyword') keyword?: string,
    @Query('enabledOnly') enabledOnly?: string,
  ) {
    const result = await this.identity.listDictTypes({
      keyword,
      enabledOnly: enabledOnly === 'true' || enabledOnly === '1',
    });
    return { data: result };
  }

  @RequirePermission('manage', 'Dict')
  @Post('types')
  async createType(
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest,
  ) {
    const input =
      typeof body === 'object' && body !== null
        ? (body as Record<string, unknown>)
        : {};
    const code = typeof input.code === 'string' ? input.code.trim() : '';
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    const description =
      typeof input.description === 'string' ? input.description.trim() : '';
    const enabled = typeof input.enabled === 'boolean' ? input.enabled : true;

    const fieldErrors: Record<string, string> = {};
    if (!code || !/^[a-z][a-z0-9_-]{1,63}$/.test(code)) {
      fieldErrors.code = '字典编码须以小写字母开头，长度 2-64 位';
    }
    if (!name || name.length > 64) {
      fieldErrors.name = '字典名称不能为空且不超过 64 个字符';
    }
    if (Object.keys(fieldErrors).length) {
      throw new AppError({
        status: 400,
        code: 'VALIDATION_FAILED',
        message: '字典类型参数校验未通过',
        fieldErrors,
      });
    }

    const created = await this.identity.createDictType(
      { code, name, description, enabled },
      request.principal!,
    );
    return { data: created };
  }

  @RequirePermission('manage', 'Dict')
  @Patch('types/:id')
  async updateType(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest,
  ) {
    const input =
      typeof body === 'object' && body !== null
        ? (body as Record<string, unknown>)
        : {};
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    const description =
      typeof input.description === 'string' ? input.description.trim() : '';
    const enabled = typeof input.enabled === 'boolean' ? input.enabled : true;

    if (!name || name.length > 64) {
      throw new AppError({
        status: 400,
        code: 'VALIDATION_FAILED',
        message: '字典名称不能为空且不超过 64 个字符',
        fieldErrors: { name: '字典名称不能为空且不超过 64 个字符' },
      });
    }

    const updated = await this.identity.updateDictType(
      id,
      { name, description, enabled },
      request.principal!,
    );
    return { data: updated };
  }

  @RequirePermission('manage', 'Dict')
  @Delete('types/:id')
  async deleteType(
    @Param('id') id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    await this.identity.deleteDictType(id, request.principal!);
    return { data: { deleted: true } };
  }

  @RequirePermission('manage', 'Dict')
  @Post('types/:typeId/items/import')
  async importItems(
    @Param('typeId') typeId: string,
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest,
  ) {
    return {
      data: await this.identity.importDictItems(
        typeId,
        body,
        request.principal!,
      ),
    };
  }
  @RequirePermission('manage', 'Dict')
  @Get('types/:typeId/items')
  async listItems(
    @Param('typeId') typeId: string,
    @Query('keyword') keyword?: string,
    @Query('enabledOnly') enabledOnly?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    const result = await this.identity.listDictItems({
      dictTypeId: typeId,
      keyword,
      enabledOnly: enabledOnly === 'true' || enabledOnly === '1',
      page: parsePositiveInt(page, 1, 10_000),
      pageSize: parsePositiveInt(pageSize, 50, 100),
    });
    return { data: result };
  }

  @RequirePermission('manage', 'Dict')
  @Post('types/:typeId/items')
  async createItem(
    @Param('typeId') typeId: string,
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest,
  ) {
    const input =
      typeof body === 'object' && body !== null
        ? (body as Record<string, unknown>)
        : {};
    const label = typeof input.label === 'string' ? input.label.trim() : '';
    const value = typeof input.value === 'string' ? input.value.trim() : '';
    const description =
      typeof input.description === 'string' ? input.description.trim() : '';
    const sortOrder = parseSortOrder(input.sortOrder);
    const color = parseColor(input.color);
    const enabled = typeof input.enabled === 'boolean' ? input.enabled : true;

    const fieldErrors: Record<string, string> = {};
    if (!label || label.length > 64) {
      fieldErrors.label = '标签不能为空且不超过 64 个字符';
    }
    if (!value || value.length > 64) {
      fieldErrors.value = '键值不能为空且不超过 64 个字符';
    }
    if (Object.keys(fieldErrors).length) {
      throw new AppError({
        status: 400,
        code: 'VALIDATION_FAILED',
        message: '字典项参数校验未通过',
        fieldErrors,
      });
    }

    const created = await this.identity.createDictItem(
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
  async updateItem(
    @Param('typeId') typeId: string,
    @Param('itemId') itemId: string,
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest,
  ) {
    const input =
      typeof body === 'object' && body !== null
        ? (body as Record<string, unknown>)
        : {};
    const label = typeof input.label === 'string' ? input.label.trim() : '';
    const value = typeof input.value === 'string' ? input.value.trim() : '';
    const description =
      typeof input.description === 'string' ? input.description.trim() : '';
    const sortOrder = parseSortOrder(input.sortOrder);
    const color = parseColor(input.color);
    const enabled = typeof input.enabled === 'boolean' ? input.enabled : true;

    const fieldErrors: Record<string, string> = {};
    if (!label || label.length > 64) {
      fieldErrors.label = '标签不能为空且不超过 64 个字符';
    }
    if (!value || value.length > 64) {
      fieldErrors.value = '键值不能为空且不超过 64 个字符';
    }
    if (Object.keys(fieldErrors).length) {
      throw new AppError({
        status: 400,
        code: 'VALIDATION_FAILED',
        message: '字典项参数校验未通过',
        fieldErrors,
      });
    }

    const updated = await this.identity.updateDictItem(
      typeId,
      itemId,
      { label, value, sortOrder, color, enabled, description },
      request.principal!,
    );
    return { data: updated };
  }

  @RequirePermission('manage', 'Dict')
  @Delete('types/:typeId/items/:itemId')
  async deleteItem(
    @Param('typeId') typeId: string,
    @Param('itemId') itemId: string,
    @Req() request: AuthenticatedRequest,
  ) {
    await this.identity.deleteDictItem(typeId, itemId, request.principal!);
    return { data: { deleted: true } };
  }
}

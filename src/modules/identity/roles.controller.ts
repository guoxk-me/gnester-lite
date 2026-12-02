import {
  asRecord,
  FieldValidator,
  parsePagination,
} from '../../common/request-parsers.js';
import { ERROR_CODES } from '../../common/error-codes.js';
import { ApiData } from '../../openapi/admin-response.js';
import {
  CreateRoleDto,
  PermissionCatalogEntryDto,
  RoleDto,
  UpdateRoleDto,
} from '../../openapi/roles.dto.js';
import { readRoleScope } from './data-scope.js';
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
import { SuperAdminOnly } from '../../common/auth-decorators.js';
import type { PermissionGrant } from '../access/access.types.js';
import { RolesAdminService } from './roles-admin.service.js';
import type { AuthenticatedRequest } from './identity.types.js';

function parsePermissions(raw: unknown): PermissionGrant[] {
  if (!Array.isArray(raw)) return [];
  const grants: PermissionGrant[] = [];
  for (const entry of raw) {
    if (typeof entry === 'string' && entry.includes(':')) {
      const [action, subject] = entry.split(':');
      if (action && subject) grants.push({ action, subject });
    } else if (
      typeof entry === 'object' &&
      entry !== null &&
      typeof (entry as Record<string, unknown>).action === 'string' &&
      typeof (entry as Record<string, unknown>).subject === 'string'
    ) {
      grants.push({
        action: String((entry as Record<string, unknown>).action),
        subject: String((entry as Record<string, unknown>).subject),
      });
    }
  }
  return grants;
}

@SuperAdminOnly()
@ApiTags('roles')
@Controller('api/roles')
export class RolesController {
  constructor(
    @Inject(RolesAdminService) private readonly roles: RolesAdminService,
  ) {}

  @Get('permissions')
  @ApiData(PermissionCatalogEntryDto, 200, 'array')
  permissionCatalog() {
    return { data: this.roles.getPermissionCatalog() };
  }

  @Get()
  @ApiData(RoleDto, 200, 'page')
  @ApiQuery({ name: 'keyword', required: false, type: String })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'pageSize', required: false, type: Number })
  async list(
    @Query('keyword') keyword?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    const result = await this.roles.listRoles({
      keyword,
      ...parsePagination({ page, pageSize }),
    });
    return { data: result };
  }

  @Get(':id')
  @ApiData(RoleDto)
  async get(@Param('id') id: string) {
    const role = await this.roles.getRole(id);
    return { data: role };
  }

  @Post()
  @ApiData(RoleDto, 201)
  @ApiBody({ type: CreateRoleDto })
  async create(@Body() body: unknown, @Req() request: AuthenticatedRequest) {
    const input = asRecord(body);
    const code = typeof input.code === 'string' ? input.code.trim() : '';
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    const description =
      typeof input.description === 'string' ? input.description : '';
    const permissions = parsePermissions(input.permissions);

    const validation = new FieldValidator();
    if (!code || !/^[a-z][a-z0-9_-]{1,63}$/.test(code)) {
      validation.errors.code = '角色编码须以小写字母开头，长度 2-64 位';
    }
    if (!name || name.length > 64) {
      validation.errors.name = '角色名称不能为空且不超过 64 个字符';
    }
    validation.assertValid('角色参数校验未通过');

    const created = await this.roles.createRole(
      {
        code,
        name,
        description,
        ...readRoleScope(input),
        permissions,
      },
      request.principal,
    );
    return { data: created };
  }

  @Patch(':id')
  @ApiData(RoleDto)
  @ApiBody({ type: UpdateRoleDto })
  async update(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest,
  ) {
    const input = asRecord(body);
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    const description =
      typeof input.description === 'string' ? input.description : '';
    const permissions = parsePermissions(input.permissions);

    if (!name || name.length > 64) {
      throw new AppError({
        status: 400,
        code: ERROR_CODES.VALIDATION_FAILED,
        message: '角色名称不能为空且不超过 64 个字符',
        fieldErrors: { name: '角色名称不能为空且不超过 64 个字符' },
      });
    }

    const updated = await this.roles.updateRole(
      id,
      {
        name,
        description,
        ...readRoleScope(input),
        permissions,
      },
      request.principal,
    );
    return { data: updated };
  }

  @Delete(':id')
  @ApiData({
    type: 'object',
    required: ['deleted'],
    properties: { deleted: { type: 'boolean' } },
  })
  async remove(@Param('id') id: string, @Req() request: AuthenticatedRequest) {
    await this.roles.deleteRole(id, request.principal);
    return { data: { deleted: true } };
  }
}

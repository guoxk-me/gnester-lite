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
import { SuperAdminOnly } from '../../common/auth-decorators.js';
import type { PermissionGrant } from '../access/access.types.js';
import { IdentityService } from './identity.service.js';
import type { AuthenticatedRequest } from './identity.types.js';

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
    @Inject(IdentityService) private readonly identity: IdentityService,
  ) {}

  @Get('permissions')
  permissionCatalog() {
    return { data: this.identity.getPermissionCatalog() };
  }

  @Get()
  async list(
    @Query('keyword') keyword?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    const result = await this.identity.listRoles({
      keyword,
      page: parsePositiveInt(page, 1, 10_000),
      pageSize: parsePositiveInt(pageSize, 20, 100),
    });
    return { data: result };
  }

  @Get(':id')
  async get(@Param('id') id: string) {
    const role = await this.identity.getRole(id);
    return { data: role };
  }

  @Post()
  async create(@Body() body: unknown, @Req() request: AuthenticatedRequest) {
    const input =
      typeof body === 'object' && body !== null
        ? (body as Record<string, unknown>)
        : {};
    const code = typeof input.code === 'string' ? input.code.trim() : '';
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    const description =
      typeof input.description === 'string' ? input.description : '';
    const permissions = parsePermissions(input.permissions);

    const fieldErrors: Record<string, string> = {};
    if (!code || !/^[a-z][a-z0-9_-]{1,63}$/.test(code)) {
      fieldErrors.code = '角色编码须以小写字母开头，长度 2-64 位';
    }
    if (!name || name.length > 64) {
      fieldErrors.name = '角色名称不能为空且不超过 64 个字符';
    }
    if (Object.keys(fieldErrors).length) {
      throw new AppError({
        status: 400,
        code: 'VALIDATION_FAILED',
        message: '角色参数校验未通过',
        fieldErrors,
      });
    }

    const created = await this.identity.createRole(
      {
        code,
        name,
        description,
        permissions,
      },
      request.principal,
    );
    return { data: created };
  }

  @Patch(':id')
  async update(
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
      typeof input.description === 'string' ? input.description : '';
    const permissions = parsePermissions(input.permissions);

    if (!name || name.length > 64) {
      throw new AppError({
        status: 400,
        code: 'VALIDATION_FAILED',
        message: '角色名称不能为空且不超过 64 个字符',
        fieldErrors: { name: '角色名称不能为空且不超过 64 个字符' },
      });
    }

    const updated = await this.identity.updateRole(
      id,
      {
        name,
        description,
        permissions,
      },
      request.principal,
    );
    return { data: updated };
  }

  @Delete(':id')
  async remove(@Param('id') id: string, @Req() request: AuthenticatedRequest) {
    await this.identity.deleteRole(id, request.principal);
    return { data: { deleted: true } };
  }
}

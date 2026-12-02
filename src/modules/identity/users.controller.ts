import { ApiData } from '../../openapi/admin-response.js';
import {
  AdminUserDto,
  CreateUserDto,
  CreatedUserDto,
  ImportUsersDto,
  PasswordResetDto,
  UpdateUserDto,
} from '../../openapi/users.dto.js';
import { UserImportReportDto } from '../../openapi/imports.dto.js';
import { ApiBody, ApiQuery, ApiTags } from '@nestjs/swagger';
import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { AppError } from '../../common/app-error.js';
import { SuperAdminOnly } from '../../common/auth-decorators.js';
import { UsersAdminService } from './users-admin.service.js';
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

@SuperAdminOnly()
@ApiTags('users')
@Controller('api/users')
export class UsersController {
  constructor(
    @Inject(UsersAdminService) private readonly usersAdmin: UsersAdminService,
  ) {}

  @Get()
  @ApiData(AdminUserDto, 200, 'page')
  @ApiQuery({ name: 'keyword', required: false, type: String })
  @ApiQuery({ name: 'enabledOnly', required: false, type: Boolean })
  @ApiQuery({ name: 'roleId', required: false, type: String })
  @ApiQuery({ name: 'departmentId', required: false, type: String })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'pageSize', required: false, type: Number })
  async list(
    @Query('keyword') keyword?: string,
    @Query('enabledOnly') enabledOnly?: string,
    @Query('roleId') roleId?: string,
    @Query('departmentId') departmentId?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    const result = await this.usersAdmin.listUsers({
      keyword,
      enabledOnly: enabledOnly === 'true' || enabledOnly === '1',
      roleId: roleId?.trim() || undefined,
      departmentId: departmentId?.trim() || undefined,
      page: parsePositiveInt(page, 1, 10_000),
      pageSize: parsePositiveInt(pageSize, 20, 100),
    });
    return { data: result };
  }

  @Get(':id')
  @ApiData(AdminUserDto)
  async get(@Param('id') id: string) {
    const user = await this.usersAdmin.getUser(id);
    return { data: user };
  }

  @Header('Cache-Control', 'no-store')
  @Post('import')
  @ApiData(UserImportReportDto, 201)
  @ApiBody({ type: ImportUsersDto })
  async importUsers(
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest,
  ) {
    return {
      data: await this.usersAdmin.importUsers(body, request.principal!),
    };
  }
  @Post()
  @ApiData(CreatedUserDto, 201)
  @ApiBody({ type: CreateUserDto })
  async create(@Body() body: unknown, @Req() request: AuthenticatedRequest) {
    const input =
      typeof body === 'object' && body !== null
        ? (body as Record<string, unknown>)
        : {};
    const username =
      typeof input.username === 'string' ? input.username.trim() : '';
    const displayName =
      typeof input.displayName === 'string' ? input.displayName.trim() : '';
    const roleId = typeof input.roleId === 'string' ? input.roleId.trim() : '';
    const departmentId =
      input.departmentId === null ||
      input.departmentId === '' ||
      input.departmentId === undefined
        ? null
        : typeof input.departmentId === 'string'
          ? input.departmentId.trim()
          : null;
    const enabled = typeof input.enabled === 'boolean' ? input.enabled : true;
    const email =
      input.email === null || input.email === '' || input.email === undefined
        ? null
        : typeof input.email === 'string'
          ? input.email.trim()
          : null;

    const fieldErrors: Record<string, string> = {};
    if (!username || username.length > 64) {
      fieldErrors.username = '用户名不能为空且不超过 64 个字符';
    }
    if (!displayName || displayName.length > 64) {
      fieldErrors.displayName = '姓名不能为空且不超过 64 个字符';
    }
    if (!roleId) {
      fieldErrors.roleId = '请选择角色';
    }
    if (email !== null && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      fieldErrors.email = '请输入有效的邮箱地址';
    }
    if (Object.keys(fieldErrors).length) {
      throw new AppError({
        status: 400,
        code: 'VALIDATION_FAILED',
        message: '用户参数校验未通过',
        fieldErrors,
      });
    }

    const created = await this.usersAdmin.createAdminUser(
      {
        username,
        displayName,
        email,
        roleId,
        departmentId,
        enabled,
      },
      request.principal,
    );
    return { data: created };
  }

  @Patch(':id')
  @ApiData(AdminUserDto)
  @ApiBody({ type: UpdateUserDto })
  async update(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest,
  ) {
    const input =
      typeof body === 'object' && body !== null
        ? (body as Record<string, unknown>)
        : {};
    const displayName =
      typeof input.displayName === 'string' ? input.displayName.trim() : '';
    const roleId = typeof input.roleId === 'string' ? input.roleId.trim() : '';
    const departmentId =
      input.departmentId === null ||
      input.departmentId === '' ||
      input.departmentId === undefined
        ? null
        : typeof input.departmentId === 'string'
          ? input.departmentId.trim()
          : null;
    const enabled = typeof input.enabled === 'boolean' ? input.enabled : true;
    const email =
      input.email === null || input.email === '' || input.email === undefined
        ? null
        : typeof input.email === 'string'
          ? input.email.trim()
          : null;

    const fieldErrors: Record<string, string> = {};
    if (!displayName || displayName.length > 64) {
      fieldErrors.displayName = '姓名不能为空且不超过 64 个字符';
    }
    if (!roleId) {
      fieldErrors.roleId = '请选择角色';
    }
    if (email !== null && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      fieldErrors.email = '请输入有效的邮箱地址';
    }
    if (Object.keys(fieldErrors).length) {
      throw new AppError({
        status: 400,
        code: 'VALIDATION_FAILED',
        message: '用户参数校验未通过',
        fieldErrors,
      });
    }

    const updated = await this.usersAdmin.updateAdminUser(
      request.principal!,
      id,
      {
        displayName,
        email,
        roleId,
        departmentId,
        enabled,
      },
    );
    return { data: updated };
  }

  @Post(':id/reset-password')
  @HttpCode(200)
  @ApiData(PasswordResetDto)
  async resetPassword(
    @Param('id') id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    const result = await this.usersAdmin.resetUserPassword(
      id,
      request.principal,
    );
    return { data: result };
  }

  @Delete(':id')
  @ApiData({
    type: 'object',
    required: ['deleted'],
    properties: { deleted: { type: 'boolean' } },
  })
  async remove(@Param('id') id: string, @Req() request: AuthenticatedRequest) {
    await this.usersAdmin.deleteAdminUser(request.principal!, id);
    return { data: { deleted: true } };
  }
}

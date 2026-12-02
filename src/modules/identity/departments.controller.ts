import { ApiData } from '../../openapi/admin-response.js';
import { AdminUserDto } from '../../openapi/users.dto.js';
import {
  CreateDepartmentDto,
  DepartmentDto,
  DepartmentTreeDto,
  DepartmentWithLeaderDto,
  ReorderDepartmentDto,
  TransferMembersDto,
  TransferredMembersDto,
  UpdateDepartmentDto,
} from '../../openapi/departments.dto.js';
import {
  ApiBody,
  ApiQuery,
  ApiTags,
  ApiExtraModels,
  getSchemaPath,
} from '@nestjs/swagger';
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
import { DepartmentsAdminService } from './departments-admin.service.js';
import { UsersAdminService } from './users-admin.service.js';
import type { AuthenticatedRequest } from './identity.types.js';

function parseSortOrder(raw: unknown): number {
  const value = Number(raw);
  if (!Number.isFinite(value)) return 0;
  return Math.max(-9999, Math.min(9999, Math.trunc(value)));
}

function parseNullableId(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === '') return null;
  return typeof raw === 'string' && raw.trim() ? raw.trim() : null;
}

@ApiTags('departments')
@Controller('api/departments')
export class DepartmentsController {
  constructor(
    @Inject(DepartmentsAdminService)
    private readonly departmentsAdmin: DepartmentsAdminService,
    @Inject(UsersAdminService) private readonly usersAdmin: UsersAdminService,
  ) {}

  @Get('tree')
  @ApiData(DepartmentTreeDto, 200, 'array')
  @ApiQuery({ name: 'includeDisabled', required: false, type: Boolean })
  async tree(
    @Query('includeDisabled') includeDisabled: string | undefined,
    @Req() request: AuthenticatedRequest,
  ) {
    const wantsAll = includeDisabled === 'true' || includeDisabled === '1';
    const canReadAll = Boolean(request.ability?.can('read', 'Department'));
    const nodes = await this.departmentsAdmin.listDepartmentTree(
      {
        enabledOnly: !(wantsAll && canReadAll),
      },
      request.principal!,
    );
    return { data: nodes };
  }

  @RequirePermission('read', 'Department')
  @Get(':id/users')
  @ApiData(AdminUserDto, 200, 'page')
  @ApiQuery({ name: 'keyword', required: false, type: String })
  @ApiQuery({ name: 'includeChildren', required: false, type: Boolean })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'pageSize', required: false, type: Number })
  async listMembers(
    @Req() request: AuthenticatedRequest,
    @Param('id') id: string,
    @Query('keyword') keyword?: string,
    @Query('includeChildren') includeChildren?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    const parsedPage = Number(page);
    const parsedPageSize = Number(pageSize);
    const isAll = id === 'all';
    const isUnassigned = id === 'unassigned';
    const includeSubDepartments =
      includeChildren !== '0' && includeChildren !== 'false';

    const result = await this.usersAdmin.listUsers(
      {
        keyword,
        departmentId: isAll || isUnassigned ? undefined : id,
        unassignedOnly: isUnassigned || undefined,
        includeSubDepartments,
        page: Number.isInteger(parsedPage) && parsedPage >= 1 ? parsedPage : 1,
        pageSize:
          Number.isInteger(parsedPageSize) && parsedPageSize >= 1
            ? Math.min(parsedPageSize, 100)
            : 20,
      },
      request.principal!,
    );
    return { data: result };
  }

  @RequirePermission('manage', 'Department')
  @Post('members/transfer')
  @ApiData(TransferredMembersDto, 201)
  @ApiBody({ type: TransferMembersDto })
  async transferMembers(
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest,
  ) {
    const input =
      typeof body === 'object' && body !== null
        ? (body as Record<string, unknown>)
        : {};
    const userIds = Array.isArray(input.userIds)
      ? input.userIds.filter((item): item is string => typeof item === 'string')
      : [];
    const targetDepartmentId = parseNullableId(input.targetDepartmentId);

    const result = await this.departmentsAdmin.transferDepartmentMembers(
      { userIds, targetDepartmentId },
      request.principal!,
    );
    return { data: result };
  }

  @RequirePermission('manage', 'Department')
  @Post()
  @ApiData(DepartmentWithLeaderDto, 201)
  @ApiBody({ type: CreateDepartmentDto })
  async create(@Body() body: unknown, @Req() request: AuthenticatedRequest) {
    const input =
      typeof body === 'object' && body !== null
        ? (body as Record<string, unknown>)
        : {};
    const parentId = parseNullableId(input.parentId);
    const code = typeof input.code === 'string' ? input.code.trim() : '';
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    const leaderUserId =
      'leaderUserId' in input ? parseNullableId(input.leaderUserId) : undefined;
    const leaderName =
      typeof input.leaderName === 'string' ? input.leaderName.trim() : '';
    const description =
      typeof input.description === 'string' ? input.description.trim() : '';
    const sortOrder = parseSortOrder(input.sortOrder);
    const enabled = typeof input.enabled === 'boolean' ? input.enabled : true;

    const fieldErrors: Record<string, string> = {};
    if (!code || !/^[a-z][a-z0-9_-]{1,63}$/.test(code)) {
      fieldErrors.code = '部门编码须以小写字母开头，长度 2-64 位';
    }
    if (!name || name.length > 64) {
      fieldErrors.name = '部门名称不能为空且不超过 64 个字符';
    }
    if (Object.keys(fieldErrors).length) {
      throw new AppError({
        status: 400,
        code: 'VALIDATION_FAILED',
        message: '部门参数校验未通过',
        fieldErrors,
      });
    }

    const created = await this.departmentsAdmin.createDepartment(
      {
        parentId,
        code,
        name,
        leaderUserId,
        leaderName,
        sortOrder,
        enabled,
        description,
      },
      request.principal!,
    );
    return { data: created };
  }

  @RequirePermission('manage', 'Department')
  @Patch(':id/reorder')
  @ApiData(DepartmentDto)
  @ApiBody({ type: ReorderDepartmentDto })
  async reorder(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest,
  ) {
    const input =
      typeof body === 'object' && body !== null
        ? (body as Record<string, unknown>)
        : {};
    const direction = input.direction;
    if (direction !== 'up' && direction !== 'down') {
      throw new AppError({
        status: 400,
        code: 'VALIDATION_FAILED',
        message: '排序方向仅支持 up 或 down',
        fieldErrors: { direction: '排序方向仅支持 up 或 down' },
      });
    }

    const updated = await this.departmentsAdmin.reorderDepartment(
      id,
      direction,
      request.principal!,
    );
    return { data: updated };
  }

  @RequirePermission('manage', 'Department')
  @Patch(':id')
  @ApiData(DepartmentWithLeaderDto)
  @ApiExtraModels(UpdateDepartmentDto)
  @ApiBody({
    schema: {
      oneOf: [
        { $ref: getSchemaPath(UpdateDepartmentDto) },
        {
          type: 'object',
          required: ['parentId'],
          additionalProperties: false,
          description: 'Move without editing department details.',
          properties: {
            parentId: { type: 'string', format: 'uuid', nullable: true },
          },
        },
      ],
    },
  })
  async update(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest,
  ) {
    const input =
      typeof body === 'object' && body !== null
        ? (body as Record<string, unknown>)
        : {};
    const parentId = parseNullableId(input.parentId);
    // AI modified: a parent-only PATCH uses the same permission, cycle checks and audit trail as an edit.
    if (
      Object.keys(input).length === 1 &&
      (input.parentId === null || parentId !== null)
    ) {
      const updated = await this.departmentsAdmin.updateDepartment(
        id,
        { parentId },
        request.principal!,
      );
      return { data: updated };
    }
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    const leaderUserId =
      'leaderUserId' in input ? parseNullableId(input.leaderUserId) : undefined;
    const leaderName =
      typeof input.leaderName === 'string' ? input.leaderName.trim() : '';
    const description =
      typeof input.description === 'string' ? input.description.trim() : '';
    const sortOrder = parseSortOrder(input.sortOrder);
    const enabled = typeof input.enabled === 'boolean' ? input.enabled : true;

    if (!name || name.length > 64) {
      throw new AppError({
        status: 400,
        code: 'VALIDATION_FAILED',
        message: '部门名称不能为空且不超过 64 个字符',
        fieldErrors: { name: '部门名称不能为空且不超过 64 个字符' },
      });
    }

    const updated = await this.departmentsAdmin.updateDepartment(
      id,
      {
        parentId,
        name,
        leaderUserId,
        leaderName,
        sortOrder,
        enabled,
        description,
      },
      request.principal!,
    );
    return { data: updated };
  }

  @RequirePermission('manage', 'Department')
  @Delete(':id')
  @ApiData({
    type: 'object',
    required: ['deleted'],
    properties: { deleted: { type: 'boolean' } },
  })
  async remove(@Param('id') id: string, @Req() request: AuthenticatedRequest) {
    await this.departmentsAdmin.deleteDepartment(id, request.principal!);
    return { data: { deleted: true } };
  }
}

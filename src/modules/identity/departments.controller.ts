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
import { IdentityService } from './identity.service.js';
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
    @Inject(IdentityService) private readonly identity: IdentityService,
  ) {}

  @Get('tree')
  async tree(
    @Query('includeDisabled') includeDisabled: string | undefined,
    @Req() request: AuthenticatedRequest,
  ) {
    const wantsAll = includeDisabled === 'true' || includeDisabled === '1';
    const canReadAll = Boolean(request.ability?.can('read', 'Department'));
    const nodes = await this.identity.listDepartmentTree({
      enabledOnly: !(wantsAll && canReadAll),
    });
    return { data: nodes };
  }

  @RequirePermission('read', 'Department')
  @Get(':id/users')
  async listMembers(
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

    const result = await this.identity.listUsers({
      keyword,
      departmentId: isAll || isUnassigned ? undefined : id,
      unassignedOnly: isUnassigned || undefined,
      includeSubDepartments,
      page: Number.isInteger(parsedPage) && parsedPage >= 1 ? parsedPage : 1,
      pageSize:
        Number.isInteger(parsedPageSize) && parsedPageSize >= 1
          ? Math.min(parsedPageSize, 100)
          : 20,
    });
    return { data: result };
  }

  @RequirePermission('manage', 'Department')
  @Post('members/transfer')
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

    const result = await this.identity.transferDepartmentMembers(
      { userIds, targetDepartmentId },
      request.principal!,
    );
    return { data: result };
  }

  @RequirePermission('manage', 'Department')
  @Post()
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

    const created = await this.identity.createDepartment(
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

    const updated = await this.identity.reorderDepartment(
      id,
      direction,
      request.principal!,
    );
    return { data: updated };
  }

  @RequirePermission('manage', 'Department')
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
    const parentId = parseNullableId(input.parentId);
    // AI modified: a parent-only PATCH uses the same permission, cycle checks and audit trail as an edit.
    if (
      Object.keys(input).length === 1 &&
      (input.parentId === null || parentId !== null)
    ) {
      const updated = await this.identity.updateDepartment(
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

    const updated = await this.identity.updateDepartment(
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
  async remove(@Param('id') id: string, @Req() request: AuthenticatedRequest) {
    await this.identity.deleteDepartment(id, request.principal!);
    return { data: { deleted: true } };
  }
}

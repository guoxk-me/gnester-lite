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
  CreateDepartmentDto,
  DepartmentDto,
  DepartmentTreeDto,
  DepartmentWithLeaderDto,
  ReorderDepartmentDto,
  TransferMembersDto,
  TransferredMembersDto,
  UpdateDepartmentDto,
} from '../../openapi/departments.dto.js';
import { AdminUserDto } from '../../openapi/users.dto.js';
import type { AppAbility } from '../access/access.types.js';
import { DepartmentsAdminService } from './departments-admin.service.js';
import {
  CurrentAbility,
  CurrentPrincipal,
} from './identity-param.decorators.js';
import {
  type CreateDepartmentPayload,
  createDepartmentSchema,
  type ReorderDepartmentPayload,
  reorderDepartmentSchema,
  type TransferMembersPayload,
  transferMembersSchema,
  type UpdateDepartmentPayload,
  updateDepartmentSchema,
} from './identity.schemas.js';
import type { AuthenticatedPrincipal } from './identity.types.js';
import { UsersAdminService } from './users-admin.service.js';

@ApiTags('departments')
@Controller('api/departments')
export class DepartmentsController {
  constructor(
    @Inject(DepartmentsAdminService)
    private readonly departmentsAdmin: DepartmentsAdminService,
    @Inject(UsersAdminService) private readonly usersAdmin: UsersAdminService,
  ) {}

  // AI modified: paginate only nodes visible under the current department scope.
  @Get('options')
  @RequirePermission('read', 'Department')
  @ApiQuery({ name: 'keyword', required: false, type: String })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'pageSize', required: false, type: Number })
  @ApiData(
    {
      type: 'object',
      properties: { id: { type: 'string' }, label: { type: 'string' } },
    },
    200,
    'page',
  )
  async options(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query('keyword') keyword?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    const paging = parsePagination({ page, pageSize });
    const tree = await this.departmentsAdmin.listDepartmentTree(
      { enabledOnly: true },
      principal,
    );
    const matches: { id: string; label: string }[] = [];
    const term =
      typeof keyword === 'string' ? keyword.trim().toLowerCase() : '';
    function visit(nodes: typeof tree) {
      for (const node of nodes) {
        if (
          node.id === term ||
          node.name.toLowerCase().includes(term) ||
          node.code.toLowerCase().includes(term)
        )
          matches.push({ id: node.id, label: node.name });
        visit(node.children);
      }
    }
    visit(tree);
    const start = (paging.page - 1) * paging.pageSize;
    return {
      data: {
        records: matches.slice(start, start + paging.pageSize),
        total: matches.length,
      },
    };
  }
  @Get('tree')
  @ApiData(DepartmentTreeDto, 200, 'array')
  @ApiQuery({ name: 'includeDisabled', required: false, type: Boolean })
  async tree(
    @Query('includeDisabled') includeDisabled: string | undefined,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @CurrentAbility() ability?: AppAbility,
  ) {
    const wantsAll = parseBooleanFlag(includeDisabled);
    const canReadAll = Boolean(ability?.can('read', 'Department'));
    const nodes = await this.departmentsAdmin.listDepartmentTree(
      {
        enabledOnly: !(wantsAll && canReadAll),
      },
      principal,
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
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') id: string,
    @Query('keyword') keyword?: string,
    @Query('includeChildren') includeChildren?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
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
        ...parsePagination({ page, pageSize }, { maxPage: Infinity }),
      },
      principal,
    );
    return { data: result };
  }

  @RequirePermission('manage', 'Department')
  @Post('members/transfer')
  @ApiData(TransferredMembersDto, 201)
  @ApiBody({ type: TransferMembersDto })
  async transferMembers(
    @Body(schemaPipe(transferMembersSchema)) input: TransferMembersPayload,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    const result = await this.departmentsAdmin.transferDepartmentMembers(
      input,
      principal,
    );
    return { data: result };
  }

  @RequirePermission('manage', 'Department')
  @Post()
  @ApiData(DepartmentWithLeaderDto, 201)
  @ApiBody({ type: CreateDepartmentDto })
  async create(
    @Body(schemaPipe(createDepartmentSchema)) input: CreateDepartmentPayload,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    const created = await this.departmentsAdmin.createDepartment(
      input,
      principal,
    );
    return { data: created };
  }

  @RequirePermission('manage', 'Department')
  @Patch(':id/reorder')
  @ApiData(DepartmentDto)
  @ApiBody({ type: ReorderDepartmentDto })
  async reorder(
    @Param('id', ParseUuidParamPipe) id: string,
    @Body(schemaPipe(reorderDepartmentSchema)) input: ReorderDepartmentPayload,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    const updated = await this.departmentsAdmin.reorderDepartment(
      id,
      input.direction,
      principal,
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
    @Param('id', ParseUuidParamPipe) id: string,
    @Body(schemaPipe(updateDepartmentSchema)) input: UpdateDepartmentPayload,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    const updated = await this.departmentsAdmin.updateDepartment(
      id,
      input,
      principal,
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
  async remove(
    @Param('id', ParseUuidParamPipe) id: string,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    await this.departmentsAdmin.deleteDepartment(id, principal);
    return { data: { deleted: true } };
  }
}

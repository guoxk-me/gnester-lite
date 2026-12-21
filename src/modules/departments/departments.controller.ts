import {
  keywordPageSchema,
  type KeywordPage,
} from '../../common/request-fields.js';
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
  ApiHeader,
  ApiExtraModels,
  ApiQuery,
  ApiTags,
  getSchemaPath,
} from '@nestjs/swagger';
import { RequirePermission } from '../../common/auth-decorators.js';
import { ParseUuidParamPipe } from '../../common/parse-uuid-param.pipe.js';
import { schemaPipe } from '../../common/schema-validation.pipe.js';
import { parseBooleanFlag } from '../../common/request-parsers.js';
import {
  ApiPagination,
  ApiData,
  ApiDeleted,
} from '../../openapi/admin-response.js';
import {
  CreateDepartmentDto,
  DepartmentDto,
  DepartmentTreeDto,
  DepartmentWithLeaderDto,
  ReorderDepartmentDto,
  TransferMembersDto,
  TransferredMembersDto,
  UpdateDepartmentDto,
} from './departments.dto.js';
import { AdminUserDto } from '../users/users.dto.js';
import type { AppAbility } from '../access/access.types.js';
import { DepartmentsAdminService } from '../identity/departments-admin.service.js';
import {
  CurrentAbility,
  OperationId,
  CurrentPrincipal,
} from '../identity/identity-param.decorators.js';
import {
  departmentMembersSchema,
  type DepartmentMembersQuery,
  type CreateDepartmentPayload,
  createDepartmentSchema,
  type ReorderDepartmentPayload,
  reorderDepartmentSchema,
  type TransferMembersPayload,
  transferMembersSchema,
  type UpdateDepartmentPayload,
  updateDepartmentSchema,
} from './departments.schemas.js';
import type { AuthenticatedPrincipal } from '../identity/identity.types.js';
import { UsersAdminService } from '../identity/users-admin.service.js';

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
  @ApiPagination()
  @ApiQuery({ name: 'keyword', required: false, type: String })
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
    @Query(schemaPipe(keywordPageSchema)) query: KeywordPage,
  ) {
    const tree = await this.departmentsAdmin.listDepartmentTree(
      { enabledOnly: true },
      principal,
    );
    const matches: { id: string; label: string }[] = [];
    const term = query.keyword?.trim().toLowerCase() ?? '';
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
    const start = (query.page - 1) * query.pageSize;
    return {
      data: {
        records: matches.slice(start, start + query.pageSize),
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
  @ApiPagination()
  @ApiQuery({ name: 'includeChildren', required: false, type: Boolean })
  @ApiQuery({ name: 'keyword', required: false, type: String })
  async listMembers(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') id: string,
    @Query(schemaPipe(departmentMembersSchema)) query: DepartmentMembersQuery,
  ) {
    const isUnassigned = id === 'unassigned';
    const { includeChildren, ...filters } = query;
    return {
      data: await this.usersAdmin.listUsers(
        {
          ...filters,
          departmentId: id === 'all' || isUnassigned ? undefined : id,
          unassignedOnly: isUnassigned || undefined,
          includeSubDepartments: includeChildren,
        },
        principal,
      ),
    };
  }

  @RequirePermission('manage', 'Department')
  @Post('members/transfer')
  @ApiHeader({
    name: 'X-Operation-Id',
    required: false,
    schema: { type: 'string', format: 'uuid' },
  })
  @ApiData(TransferredMembersDto, 201)
  @ApiBody({ type: TransferMembersDto })
  async transferMembers(
    @Body(schemaPipe(transferMembersSchema)) input: TransferMembersPayload,
    @OperationId() operationId: string | undefined,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    const result = await this.departmentsAdmin.transferDepartmentMembers(
      input,
      principal,
      operationId,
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
  @ApiDeleted()
  async remove(
    @Param('id', ParseUuidParamPipe) id: string,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    await this.departmentsAdmin.deleteDepartment(id, principal);
    return { data: { deleted: true } };
  }
}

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
import { ApiBody, ApiQuery, ApiTags } from '@nestjs/swagger';
import { SuperAdminOnly } from '../../common/auth-decorators.js';
import { ParseUuidParamPipe } from '../../common/parse-uuid-param.pipe.js';
import { schemaPipe } from '../../common/schema-validation.pipe.js';
import { parsePagination } from '../../common/request-parsers.js';
import { ApiData } from '../../openapi/admin-response.js';
import {
  CreateRoleDto,
  PermissionCatalogEntryDto,
  RoleDto,
  UpdateRoleDto,
} from '../../openapi/roles.dto.js';
import { CurrentPrincipal } from './identity-param.decorators.js';
import {
  type CreateRolePayload,
  createRoleSchema,
  type UpdateRolePayload,
  updateRoleSchema,
} from './identity.schemas.js';
import type { AuthenticatedPrincipal } from './identity.types.js';
import { RolesAdminService } from './roles-admin.service.js';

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
  async get(@Param('id', ParseUuidParamPipe) id: string) {
    const role = await this.roles.getRole(id);
    return { data: role };
  }

  @Post()
  @ApiData(RoleDto, 201)
  @ApiBody({ type: CreateRoleDto })
  async create(
    @Body(schemaPipe(createRoleSchema)) input: CreateRolePayload,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    const created = await this.roles.createRole(input, principal);
    return { data: created };
  }

  @Patch(':id')
  @ApiData(RoleDto)
  @ApiBody({ type: UpdateRoleDto })
  async update(
    @Param('id', ParseUuidParamPipe) id: string,
    @Body(schemaPipe(updateRoleSchema)) input: UpdateRolePayload,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    const updated = await this.roles.updateRole(id, input, principal);
    return { data: updated };
  }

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
    await this.roles.deleteRole(id, principal);
    return { data: { deleted: true } };
  }
}

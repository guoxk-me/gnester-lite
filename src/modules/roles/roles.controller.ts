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
import { ApiBody, ApiQuery, ApiTags } from '@nestjs/swagger';
import { SuperAdminOnly } from '../../common/auth-decorators.js';
import { ParseUuidParamPipe } from '../../common/parse-uuid-param.pipe.js';
import { schemaPipe } from '../../common/schema-validation.pipe.js';
import {
  ApiPagination,
  ApiData,
  ApiDeleted,
} from '../../openapi/admin-response.js';
import {
  CreateRoleDto,
  PermissionCatalogEntryDto,
  RoleDto,
  UpdateRoleDto,
} from './roles.dto.js';
import { CurrentPrincipal } from '../identity/identity-param.decorators.js';
import {
  type CreateRolePayload,
  createRoleSchema,
  type UpdateRolePayload,
  updateRoleSchema,
} from './roles.schemas.js';
import type { AuthenticatedPrincipal } from '../identity/identity.types.js';
import { RolesAdminService } from '../identity/roles-admin.service.js';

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
  @ApiPagination()
  @ApiQuery({ name: 'keyword', required: false, type: String })
  async list(@Query(schemaPipe(keywordPageSchema)) query: KeywordPage) {
    return { data: await this.roles.listRoles(query) };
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
  @ApiDeleted()
  async remove(
    @Param('id', ParseUuidParamPipe) id: string,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    await this.roles.deleteRole(id, principal);
    return { data: { deleted: true } };
  }
}

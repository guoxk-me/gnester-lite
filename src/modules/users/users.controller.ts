import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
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
  AdminUserDto,
  CreateUserDto,
  CreatedUserDto,
  PasswordResetDto,
  UpdateUserDto,
} from './users.dto.js';
import { CurrentPrincipal } from '../identity/identity-param.decorators.js';
import {
  userListSchema,
  type UserListFilters,
  type CreateUserPayload,
  createUserSchema,
  type UpdateUserPayload,
  updateUserSchema,
} from './users.schemas.js';
import type { AuthenticatedPrincipal } from '../identity/identity.types.js';
import { UsersAdminService } from '../identity/users-admin.service.js';

@SuperAdminOnly()
@ApiTags('users')
@Controller('api/users')
export class UsersController {
  constructor(
    @Inject(UsersAdminService) private readonly usersAdmin: UsersAdminService,
  ) {}

  @Get()
  @ApiData(AdminUserDto, 200, 'page')
  @ApiPagination()
  @ApiQuery({ name: 'departmentId', required: false, type: String })
  @ApiQuery({ name: 'roleId', required: false, type: String })
  @ApiQuery({ name: 'enabledOnly', required: false, type: Boolean })
  @ApiQuery({ name: 'keyword', required: false, type: String })
  async list(@Query(schemaPipe(userListSchema)) query: UserListFilters) {
    return { data: await this.usersAdmin.listUsers(query) };
  }

  @Get(':id')
  @ApiData(AdminUserDto)
  async get(@Param('id', ParseUuidParamPipe) id: string) {
    const user = await this.usersAdmin.getUser(id);
    return { data: user };
  }

  @Post()
  @ApiData(CreatedUserDto, 201)
  @ApiBody({ type: CreateUserDto })
  async create(
    @Body(schemaPipe(createUserSchema)) input: CreateUserPayload,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    const created = await this.usersAdmin.createAdminUser(input, principal);
    return { data: created };
  }

  @Patch(':id')
  @ApiData(AdminUserDto)
  @ApiBody({ type: UpdateUserDto })
  async update(
    @Param('id', ParseUuidParamPipe) id: string,
    @Body(schemaPipe(updateUserSchema)) input: UpdateUserPayload,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    const updated = await this.usersAdmin.updateAdminUser(principal, id, input);
    return { data: updated };
  }

  @Post(':id/reset-password')
  @HttpCode(200)
  @ApiData(PasswordResetDto)
  async resetPassword(
    @Param('id', ParseUuidParamPipe) id: string,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    const result = await this.usersAdmin.resetUserPassword(id, principal);
    return { data: result };
  }

  @Delete(':id')
  @ApiDeleted()
  async remove(
    @Param('id', ParseUuidParamPipe) id: string,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    await this.usersAdmin.deleteAdminUser(principal, id);
    return { data: { deleted: true } };
  }
}

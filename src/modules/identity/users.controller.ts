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
} from '@nestjs/common';
import { ApiBody, ApiQuery, ApiTags } from '@nestjs/swagger';
import { SuperAdminOnly } from '../../common/auth-decorators.js';
import { ParseUuidParamPipe } from '../../common/parse-uuid-param.pipe.js';
import { schemaPipe } from '../../common/schema-validation.pipe.js';
import {
  parseBooleanFlag,
  parseOptionalText,
  parsePagination,
} from '../../common/request-parsers.js';
import { ApiData } from '../../openapi/admin-response.js';
import { UserImportReportDto } from '../../openapi/imports.dto.js';
import {
  AdminUserDto,
  CreateUserDto,
  CreatedUserDto,
  ImportUsersDto,
  PasswordResetDto,
  UpdateUserDto,
} from '../../openapi/users.dto.js';
import { CurrentPrincipal } from './identity-param.decorators.js';
import {
  type CreateUserPayload,
  createUserSchema,
  type UpdateUserPayload,
  updateUserSchema,
} from './identity.schemas.js';
import type { AuthenticatedPrincipal } from './identity.types.js';
import { UsersAdminService } from './users-admin.service.js';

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
      enabledOnly: parseBooleanFlag(enabledOnly),
      roleId: parseOptionalText(roleId),
      departmentId: parseOptionalText(departmentId),
      ...parsePagination({ page, pageSize }),
    });
    return { data: result };
  }

  @Get(':id')
  @ApiData(AdminUserDto)
  async get(@Param('id', ParseUuidParamPipe) id: string) {
    const user = await this.usersAdmin.getUser(id);
    return { data: user };
  }

  @Header('Cache-Control', 'no-store')
  @Post('import')
  @ApiData(UserImportReportDto, 201)
  @ApiBody({ type: ImportUsersDto })
  async importUsers(
    @Body() body: unknown,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    return {
      data: await this.usersAdmin.importUsers(body, principal),
    };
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
  @ApiData({
    type: 'object',
    required: ['deleted'],
    properties: { deleted: { type: 'boolean' } },
  })
  async remove(
    @Param('id', ParseUuidParamPipe) id: string,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    await this.usersAdmin.deleteAdminUser(principal, id);
    return { data: { deleted: true } };
  }
}

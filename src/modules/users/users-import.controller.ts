import { Body, Controller, Header, Inject, Post } from '@nestjs/common';
import { ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SuperAdminOnly } from '../../common/auth-decorators.js';
import { ApiData } from '../../openapi/admin-response.js';
import { CurrentPrincipal } from '../identity/identity-param.decorators.js';
import type { AuthenticatedPrincipal } from '../identity/identity.types.js';
import { UsersImportService } from '../identity/users-import.service.js';
import { UserImportReportDto, ImportUsersDto } from './users.dto.js';

@SuperAdminOnly()
@ApiTags('users')
@Controller('api/users')
export class UsersImportController {
  constructor(
    @Inject(UsersImportService) private readonly imports: UsersImportService,
  ) {}

  @ApiOperation({
    summary: undefined,
    operationId: 'UsersController_importUsers',
  })
  @Header('Cache-Control', 'no-store')
  @Post('import')
  @ApiData(UserImportReportDto, 201)
  @ApiBody({ type: ImportUsersDto })
  async importUsers(
    @Body() body: unknown,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    return {
      data: await this.imports.importUsers(body, principal),
    };
  }
}

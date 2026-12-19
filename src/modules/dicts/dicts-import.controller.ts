import { Body, Controller, Inject, Param, Post } from '@nestjs/common';
import { ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermission } from '../../common/auth-decorators.js';
import { ParseUuidParamPipe } from '../../common/parse-uuid-param.pipe.js';
import { ApiData } from '../../openapi/admin-response.js';
import { BatchImportReportDto } from '../../openapi/imports.dto.js';
import { CurrentPrincipal } from '../identity/identity-param.decorators.js';
import type { AuthenticatedPrincipal } from '../identity/identity.types.js';
import { DictsImportService } from '../identity/dicts-import.service.js';
import { ImportDictItemsDto } from './dicts.dto.js';

@ApiTags('dicts')
@Controller('api/dicts')
export class DictsImportController {
  constructor(
    @Inject(DictsImportService) private readonly imports: DictsImportService,
  ) {}

  @ApiOperation({
    summary: undefined,
    operationId: 'DictsController_importItems',
  })
  @RequirePermission('manage', 'Dict')
  @Post('types/:typeId/items/import')
  @ApiData(BatchImportReportDto, 201)
  @ApiBody({ type: ImportDictItemsDto })
  async importItems(
    @Param('typeId', ParseUuidParamPipe) typeId: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    return {
      data: await this.imports.importDictItems(typeId, body, principal),
    };
  }
}

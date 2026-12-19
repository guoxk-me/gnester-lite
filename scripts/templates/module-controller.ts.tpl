import { Body, Controller, Delete, Get, Inject, Param, Patch, Post, Query__REQ_IMPORT__ } from '@nestjs/common';
import { ApiBody, __QUERY_IMPORT__ ApiTags } from '@nestjs/swagger';
import { RequirePermission } from '../../common/auth-decorators.js';
import { ParseUuidParamPipe } from '../../common/parse-uuid-param.pipe.js';
import { schemaPipe } from '../../common/schema-validation.pipe.js';
import { ApiData, ApiDeleted, ApiPagination } from '../../openapi/admin-response.js';
import { __MODEL__Service } from './__NAME__.service.js';
import { Create__SUBJECT__Dto, Update__SUBJECT__Dto, __SUBJECT__Dto } from './__NAME__.dto.js';
import {
  createSchema, updateSchema, listSchema, type CreateInput, type UpdateInput, type ListQuery,
} from './__NAME__.schemas.js';__SCOPE_IMPORTS__

@ApiTags('__NAME__')
__CLASS_PERMISSION__
@Controller('api/__NAME__')
export class __MODEL__Controller {
  constructor(
    @Inject(__MODEL__Service) private readonly records: __MODEL__Service,__SCOPE_INJECTION__
  ) {}
__SCOPE_RESOLUTION__
  __READ__
  @Get()
  @ApiPagination()
  __FILTER_QUERY__
  @ApiData(__SUBJECT__Dto, 200, 'page')
  async list(__REQUEST__@Query(schemaPipe(listSchema)) query: ListQuery) {
    return { data: await this.records.list(query__SCOPE_ARG__) };
  }

  __READ__
  @Get(':id')
  @ApiData(__SUBJECT__Dto)
  async get(__REQUEST__@Param('id', ParseUuidParamPipe) id: string) {
    return { data: await this.records.get(id__SCOPE_ARG__) };
  }

  __CREATE__
  @Post()
  @ApiBody({type:Create__SUBJECT__Dto})
  @ApiData(__SUBJECT__Dto, 201)
  async create(__REQUEST__@Body(schemaPipe(createSchema)) input: CreateInput) {
    return { data: await this.records.create(__CREATE_INPUT__) };
  }

  __UPDATE__
  @Patch(':id')
  @ApiBody({type:Update__SUBJECT__Dto})
  @ApiData(__SUBJECT__Dto)
  async update(__REQUEST__@Param('id', ParseUuidParamPipe) id: string, __UPDATE_BODY__) {__UPDATE_SCOPE_CHECK__
    return { data: await this.records.update(id, changes__UPDATE_SCOPE_ARG__) };
  }

  __DELETE__
  @Delete(':id')
  @ApiDeleted()
  async remove(__REQUEST__@Param('id', ParseUuidParamPipe) id: string) {
    return { data: await this.records.remove(id__SCOPE_ARG__) };
  }
}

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
  Res,
} from '@nestjs/common';
import { ApiBody, ApiOkResponse, ApiQuery, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import {
  RequirePermission,
  SkipSessionActivity,
} from '../../common/auth-decorators.js';
import { ParseUuidParamPipe } from '../../common/parse-uuid-param.pipe.js';
import { schemaPipe } from '../../common/schema-validation.pipe.js';
import { paginationSchema } from '../../common/request-fields.js';
import type { Pagination } from '../../common/pagination.js';
import {
  ApiPagination,
  ApiData,
  ApiDeleted,
} from '../../openapi/admin-response.js';
import { CurrentPrincipal } from '../identity/identity-param.decorators.js';
import type { AuthenticatedPrincipal } from '../identity/identity.types.js';
import { AiHistoryService } from './ai-history.service.js';
import { AiGatewayService } from './ai-gateway.service.js';
import {
  titleSchema,
  turnSchema,
  historySchema,
  checkpointSchema,
} from './ai.schemas.js';
import type { Turn, HistoryQuery, Checkpoint } from './ai.types.js';
import {
  ConversationDto,
  ConversationDetailDto,
  TitleDto,
  RunDto,
  TurnDto,
  CheckpointDto,
} from './ai.dto.js';

@ApiTags('ai')
@RequirePermission('read', 'Ai')
@Controller('api/ai')
export class AiController {
  constructor(
    @Inject(AiHistoryService) private readonly history: AiHistoryService,
    @Inject(AiGatewayService) private readonly gateway: AiGatewayService,
  ) {}
  @Get('conversations')
  @ApiData(ConversationDto, 200, 'page')
  @ApiPagination()
  async list(
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
    @Query(schemaPipe(paginationSchema())) query: Pagination,
  ) {
    return { data: await this.history.conversations(actor.user.id, query) };
  }
  @Post('conversations')
  @ApiBody({ type: TitleDto })
  @ApiData(ConversationDto, 201)
  async create(
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
    @Body(schemaPipe(titleSchema)) input: TitleDto,
  ) {
    return { data: await this.history.create(actor.user.id, input.title) };
  }
  @Get('conversations/:id')
  @ApiData(ConversationDetailDto)
  async detail(
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
    @Param('id', ParseUuidParamPipe) id: string,
  ) {
    return { data: await this.history.conversation(actor.user.id, id) };
  }
  @Patch('conversations/:id')
  @ApiBody({ type: TitleDto })
  @ApiData(TitleDto)
  async rename(
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
    @Param('id', ParseUuidParamPipe) id: string,
    @Body(schemaPipe(titleSchema)) input: TitleDto,
  ) {
    return { data: await this.history.rename(actor.user.id, id, input.title) };
  }
  @Delete('conversations/:id')
  @ApiDeleted()
  async remove(
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
    @Param('id', ParseUuidParamPipe) id: string,
  ) {
    return { data: await this.history.remove(actor.user.id, id) };
  }
  @Get('runs')
  @ApiData(RunDto, 200, 'page')
  @ApiPagination()
  @ApiQuery({ name: 'q', required: false })
  @ApiQuery({ name: 'days', type: Number, required: false })
  @ApiQuery({ name: 'toolName', required: false })
  async search(
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
    @Query(schemaPipe(historySchema)) query: HistoryQuery,
  ) {
    return { data: await this.history.search(actor.user.id, query) };
  }
  @Get('runs/:id')
  @ApiData(RunDto)
  async run(
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
    @Param('id', ParseUuidParamPipe) id: string,
  ) {
    return { data: await this.history.run(actor.user.id, id) };
  }
  @Patch('runs/:id')
  @SkipSessionActivity()
  @ApiBody({ type: CheckpointDto })
  @ApiData({ type: 'object', properties: { id: { type: 'string' } } })
  async checkpoint(
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
    @Param('id', ParseUuidParamPipe) id: string,
    @Body(schemaPipe(checkpointSchema)) input: Checkpoint,
  ) {
    return { data: await this.history.checkpoint(actor.user.id, id, input) };
  }
  @Post('conversations/:id/completions')
  @SkipSessionActivity()
  @ApiBody({ type: TurnDto })
  @ApiOkResponse({
    description: 'run, text-delta, tool-call, usage, done or error',
    content: { 'text/event-stream': { schema: { type: 'string' } } },
  })
  async stream(
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
    @Param('id', ParseUuidParamPipe) id: string,
    @Body(schemaPipe(turnSchema)) turn: Turn,
    @Res() response: Response,
  ) {
    const abort = new AbortController();
    response.once('close', () => {
      if (!response.writableEnded) abort.abort();
    });
    // AI modified: preserve ordinary JSON authentication, validation and quota errors before streaming.
    await this.gateway.stream(
      actor.user.id,
      id,
      turn,
      abort.signal,
      (event, payload) => {
        if (!response.headersSent)
          response.status(200).set({
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-Accel-Buffering': 'no',
          });
        if (!abort.signal.aborted)
          response.write(
            'event: ' + event + '\ndata: ' + JSON.stringify(payload) + '\n\n',
          );
      },
    );
    response.end();
  }
}

import {
  asRecord,
  parseBooleanFlag,
  parseOptionalText,
  parsePagination,
} from '../../common/request-parsers.js';
import { ERROR_CODES } from '../../common/error-codes.js';
import { ApiData } from '../../openapi/admin-response.js';
import { StoredFileDto } from '../../openapi/files.dto.js';
import {
  ApiBody,
  ApiHeader,
  ApiConsumes,
  ApiOperation,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  Body,
  type CallHandler,
  Controller,
  Delete,
  type ExecutionContext,
  Get,
  Inject,
  Injectable,
  type NestInterceptor,
  Param,
  PayloadTooLargeException,
  Post,
  Query,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import type { Observable } from 'rxjs';
import { AppError } from '../../common/app-error.js';
import {
  AllowMustChangePassword,
  RequirePermission,
  OptionalAuthContext,
} from '../../common/auth-decorators.js';
import { ParseUuidParamPipe } from '../../common/parse-uuid-param.pipe.js';
import type { HttpConfiguration } from '../../config/configuration.js';
import { FilesAdminService } from './files-admin.service.js';
import { CurrentPrincipal, OperationId } from './identity-param.decorators.js';
import type { AuthenticatedPrincipal } from './identity.types.js';

interface UploadedMultipartFile {
  readonly originalname: string;
  readonly mimetype: string;
  readonly buffer: Buffer;
  readonly size: number;
}

function decodeOriginalName(raw: string): string {
  // Multer decodes multipart header filenames as latin1 by default; recover UTF-8 when valid.
  try {
    const recovered = Buffer.from(raw, 'latin1').toString('utf8');
    if (recovered && !recovered.includes('\uFFFD')) {
      return recovered;
    }
  } catch {
    // Fallback to raw filename
  }
  return raw;
}

@Injectable()
export class ConfiguredFileUploadInterceptor implements NestInterceptor {
  private readonly maxFileSizeBytes: number;
  private readonly delegate: NestInterceptor;

  constructor(
    @Inject(ConfigService)
    configService: ConfigService<HttpConfiguration, true>,
  ) {
    this.maxFileSizeBytes = configService.get('storage', {
      infer: true,
    }).maxFileSizeBytes;
    const DelegateClass = FileInterceptor('file', {
      limits: { fileSize: this.maxFileSizeBytes },
    });
    this.delegate = new DelegateClass();
  }

  async intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Promise<Observable<unknown>> {
    try {
      return await this.delegate.intercept(context, next);
    } catch (error) {
      if (error instanceof PayloadTooLargeException) {
        const maxMb = Math.max(
          1,
          Math.round(this.maxFileSizeBytes / (1024 * 1024)),
        );
        throw new AppError({
          status: 413,
          code: ERROR_CODES.FILE_TOO_LARGE,
          message: `文件大小不能超过 ${maxMb} MB`,
        });
      }
      throw error;
    }
  }
}

@ApiTags('files')
@Controller('api/files')
export class FilesController {
  constructor(
    @Inject(FilesAdminService) private readonly fileAdmin: FilesAdminService,
  ) {}

  @ApiHeader({
    name: 'X-Operation-Id',
    required: false,
    schema: {
      type: 'string',
      format: 'uuid',
      description: 'UUID v4 for retrying the same write.',
    },
  })
  @Post('upload')
  @UseInterceptors(ConfiguredFileUploadInterceptor)
  @ApiData(StoredFileDto, 201)
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: { type: 'string', format: 'binary' },
        category: { type: 'string' },
      },
    },
  })
  async upload(
    @UploadedFile() file: UploadedMultipartFile | undefined,
    @Body() body: unknown,
    @OperationId() operationId: string | undefined,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    if (!file) {
      throw new AppError({
        status: 400,
        code: ERROR_CODES.FILE_REQUIRED,
        message: '请选择需要上传的文件',
      });
    }
    const input = asRecord(body);
    const category =
      typeof input.category === 'string' && input.category.trim()
        ? input.category.trim()
        : undefined;

    const uploaded = await this.fileAdmin.uploadFile(
      {
        operationId,
        originalName: decodeOriginalName(file.originalname || 'untitled'),
        mimeType: file.mimetype || 'application/octet-stream',
        buffer: file.buffer,
        category,
      },
      principal,
    );
    return { data: uploaded };
  }

  @ApiOperation({ security: [{ session: [] }] })
  @ApiHeader({
    name: 'X-Auth-Context',
    required: false,
    description: 'When provided, must match the cookie session.',
  })
  @OptionalAuthContext()
  @AllowMustChangePassword()
  @Get(':id/content')
  @ApiResponse({
    status: 200,
    content: {
      '*/*': {
        schema: { type: 'string', format: 'binary' },
      },
    },
  })
  @ApiQuery({ name: 'download', required: false, type: Boolean })
  async content(
    @Param('id', ParseUuidParamPipe) id: string,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query('download') download: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const { file, stream } = await this.fileAdmin.getStoredFileContent(
      id,
      principal,
    );
    const isDownload = parseBooleanFlag(download);
    const dispositionType = isDownload ? 'attachment' : 'inline';
    const encodedName = encodeURIComponent(file.originalName);

    response.setHeader('Content-Type', file.mimeType);
    response.setHeader('Content-Length', String(file.sizeBytes));
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader(
      'Content-Disposition',
      `${dispositionType}; filename*=UTF-8''${encodedName}`,
    );
    response.setHeader('Cache-Control', 'private, no-store');
    return new StreamableFile(stream);
  }

  @RequirePermission('manage', 'File')
  @Get('summary')
  @ApiData({
    type: 'object',
    properties: {
      total: { type: 'number' },
      bytes: { type: 'number' },
      unused: { type: 'number' },
    },
  })
  async summary(@CurrentPrincipal() actor: AuthenticatedPrincipal) {
    return { data: await this.fileAdmin.summary(actor) };
  }
  @RequirePermission('manage', 'File')
  @Get(':id/references')
  @ApiData({
    type: 'array',
    items: {
      type: 'object',
      properties: {
        kind: { type: 'string' },
        sourceId: { type: 'string' },
        label: { type: 'string' },
      },
    },
  })
  async references(
    @Param('id', ParseUuidParamPipe) id: string,
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
  ) {
    return { data: await this.fileAdmin.references(id, actor) };
  }
  @RequirePermission('manage', 'File')
  @Get()
  @ApiData(StoredFileDto, 200, 'page')
  @ApiQuery({ name: 'kind', required: false, type: String })
  @ApiQuery({ name: 'usage', required: false, type: String })
  @ApiQuery({ name: 'id', required: false, type: String })
  @ApiQuery({ name: 'keyword', required: false, type: String })
  @ApiQuery({ name: 'category', required: false, type: String })
  @ApiQuery({ name: 'mimePrefix', required: false, type: String })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'pageSize', required: false, type: Number })
  async list(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query('kind') kind?: string,
    @Query('usage') usage?: string,
    @Query('id') id?: string,
    @Query('keyword') keyword?: string,
    @Query('category') category?: string,
    @Query('mimePrefix') mimePrefix?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    const result = await this.fileAdmin.listStoredFiles(
      {
        kind: parseOptionalText(kind),
        usage: parseOptionalText(usage),
        id: parseOptionalText(id),
        keyword: parseOptionalText(keyword),
        category: parseOptionalText(category),
        mimePrefix: parseOptionalText(mimePrefix),
        ...parsePagination({ page, pageSize }),
      },
      principal,
    );
    return { data: result };
  }

  @RequirePermission('manage', 'File')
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
    await this.fileAdmin.deleteStoredFile(id, principal);
    return { data: { deleted: true } };
  }
}

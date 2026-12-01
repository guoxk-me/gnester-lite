import { ApiTags, ApiOperation } from '@nestjs/swagger';
import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { readOperationId } from '../../common/complete-write.js';
import { AppError } from '../../common/app-error.js';
import {
  AllowMustChangePassword,
  RequirePermission,
  SkipAuthContext,
} from '../../common/auth-decorators.js';
import { IdentityService } from './identity.service.js';
import type { AuthenticatedRequest } from './identity.types.js';

interface UploadedMultipartFile {
  readonly originalname: string;
  readonly mimetype: string;
  readonly buffer: Buffer;
  readonly size: number;
}

function parsePositiveInt(
  raw: string | undefined,
  fallback: number,
  max: number,
): number {
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1) return fallback;
  return Math.min(parsed, max);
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

@ApiTags('files')
@Controller('api/files')
export class FilesController {
  constructor(
    @Inject(IdentityService) private readonly identity: IdentityService,
  ) {}

  @Post('upload')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: {
        // Hard upper ceiling; FilesService enforces the configured STORAGE_MAX_FILE_SIZE_MB.
        fileSize: 100 * 1024 * 1024,
      },
    }),
  )
  async upload(
    @UploadedFile() file: UploadedMultipartFile | undefined,
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest,
  ) {
    if (!file) {
      throw new AppError({
        status: 400,
        code: 'FILE_REQUIRED',
        message: '请选择需要上传的文件',
      });
    }
    const input =
      typeof body === 'object' && body !== null
        ? (body as Record<string, unknown>)
        : {};
    const category =
      typeof input.category === 'string' && input.category.trim()
        ? input.category.trim()
        : undefined;

    const uploaded = await this.identity.uploadFile(
      {
        operationId: readOperationId(request.get('X-Operation-Id')),
        originalName: decodeOriginalName(file.originalname || 'untitled'),
        mimeType: file.mimetype || 'application/octet-stream',
        buffer: file.buffer,
        category,
      },
      request.principal!,
    );
    return { data: uploaded };
  }

  @ApiOperation({ security: [{ session: [] }] })
  @SkipAuthContext()
  @AllowMustChangePassword()
  @Get(':id/content')
  async content(
    @Param('id') id: string,
    @Query('download') download: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const { file, stream } = await this.identity.getStoredFileContent(id);
    const isDownload = download === '1' || download === 'true';
    const dispositionType = isDownload ? 'attachment' : 'inline';
    const encodedName = encodeURIComponent(file.originalName);

    response.setHeader('Content-Type', file.mimeType);
    response.setHeader('Content-Length', String(file.sizeBytes));
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader(
      'Content-Disposition',
      `${dispositionType}; filename*=UTF-8''${encodedName}`,
    );
    response.setHeader('Cache-Control', 'private, max-age=300');
    return new StreamableFile(stream);
  }

  @RequirePermission('manage', 'File')
  @Get()
  async list(
    @Query('keyword') keyword?: string,
    @Query('category') category?: string,
    @Query('mimePrefix') mimePrefix?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    const result = await this.identity.listStoredFiles({
      keyword: keyword?.trim() || undefined,
      category: category?.trim() || undefined,
      mimePrefix: mimePrefix?.trim() || undefined,
      page: parsePositiveInt(page, 1, 10_000),
      pageSize: parsePositiveInt(pageSize, 20, 100),
    });
    return { data: result };
  }

  @RequirePermission('manage', 'File')
  @Delete(':id')
  async remove(@Param('id') id: string, @Req() request: AuthenticatedRequest) {
    await this.identity.deleteStoredFile(id, request.principal!);
    return { data: { deleted: true } };
  }
}

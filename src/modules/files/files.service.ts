import { ERROR_CODES } from '../../common/error-codes.js';
import { S3Client } from '@aws-sdk/client-s3';
import { S3StorageDriver } from './s3.driver.js';
import { completeWrite } from '../../common/complete-write.js';
import { createHash, randomUUID } from 'node:crypto';
import { extname } from 'node:path';
import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, type EntityManager, type Repository } from 'typeorm';
import { AppError } from '../../common/app-error.js';
import { escapeLikePattern, isUuid } from '../../common/request-parsers.js';
import type {
  HttpConfiguration,
  StorageConfiguration,
} from '../../config/configuration.js';
import {
  ALLOWED_FILE_MIME_TYPES,
  type StorageDriver,
  type StoredFileContentResult,
  type StoredFileDto,
  type StoredFileListQuery,
  type StoredFileListResult,
  type UploadStoredFileInput,
} from './files.types.js';
import { LocalDiskStorageDriver } from './local-disk.driver.js';
import { assertFileSignature } from './file-signature.js';
import { StoredFileEntity } from './stored-file.entity.js';

const ALLOWED_MIME_SET = new Set<string>(ALLOWED_FILE_MIME_TYPES);

function sanitizeExtension(originalName: string): string {
  const raw = extname(originalName).toLowerCase();
  if (!raw || raw.length > 12 || !/^\.[a-z0-9]+$/.test(raw)) return '';
  return raw;
}

function inferCategory(mimeType: string, requested?: string): string {
  const trimmed = requested?.trim();
  if (trimmed && trimmed.length <= 64) return trimmed;
  if (mimeType.startsWith('image/')) return 'image';
  if (
    mimeType === 'application/pdf' ||
    mimeType.startsWith('text/') ||
    mimeType.includes('document') ||
    mimeType.includes('sheet') ||
    mimeType.includes('presentation')
  ) {
    return 'document';
  }
  return 'general';
}

function toDto(entity: StoredFileEntity): StoredFileDto {
  return {
    id: entity.id,
    storageDriver: entity.storageDriver,
    originalName: entity.originalName,
    mimeType: entity.mimeType,
    sizeBytes: Number(entity.sizeBytes) || 0,
    sha256: entity.sha256,
    category: entity.category,
    uploaderId: entity.uploaderId,
    uploaderName: entity.uploaderName,
    url: `/api/files/${entity.id}/content`,
    downloadUrl: `/api/files/${entity.id}/content?download=1`,
    createdAt: entity.createdAt.toISOString(),
  };
}

@Injectable()
export class FilesService implements OnModuleDestroy {
  private readonly storage: StorageConfiguration;
  private readonly uploadDriver: StorageDriver;
  private readonly local: LocalDiskStorageDriver;
  private readonly s3?: S3StorageDriver;
  private readonly s3Client?: S3Client;

  constructor(
    @Inject(DataSource) private readonly dataSource: DataSource,
    @Inject(ConfigService)
    configService: ConfigService<HttpConfiguration, true>,
  ) {
    this.storage = configService.get('storage', { infer: true });
    this.local = new LocalDiskStorageDriver(this.storage.localDir);
    const connection = this.storage.s3;
    if (connection) {
      this.s3Client = new S3Client({
        credentials: {
          accessKeyId: connection.accessKeyId,
          secretAccessKey: connection.secretAccessKey,
        },
        region: connection.region,
        endpoint: connection.endpoint,
        forcePathStyle: connection.forcePathStyle,
      });
      this.s3 = new S3StorageDriver(this.s3Client, connection.bucket);
    }
    this.uploadDriver = this.driverFor(this.storage.driver);
  }

  onModuleDestroy() {
    this.s3Client?.destroy();
  }

  private driverFor(name: string): StorageDriver {
    // AI modified: the row identifies where its bytes live, including after the default changes.
    if (name === 'local') return this.local;
    if (name === 's3' && this.s3) return this.s3;
    throw new AppError({
      status: 503,
      code: ERROR_CODES.FILE_STORAGE_UNAVAILABLE,
      message: '文件存储服务暂不可用',
    });
  }

  countStoredFiles(manager: EntityManager): Promise<number> {
    return this.repo(manager).count();
  }

  private repo(manager?: EntityManager): Repository<StoredFileEntity> {
    return (manager ?? this.dataSource.manager).getRepository(StoredFileEntity);
  }

  get storageDriver() {
    return this.storage.driver;
  }

  getMaxFileSizeBytes(): number {
    return this.storage.maxFileSizeBytes;
  }

  async uploadFile(input: UploadStoredFileInput): Promise<StoredFileDto> {
    const mimeType = input.mimeType.trim().toLowerCase();
    if (!ALLOWED_MIME_SET.has(mimeType)) {
      throw new AppError({
        status: 400,
        code: ERROR_CODES.FILE_TYPE_NOT_ALLOWED,
        message: `不支持的文件类型：${mimeType || 'unknown'}`,
      });
    }
    if (!input.buffer.length) {
      throw new AppError({
        status: 400,
        code: ERROR_CODES.FILE_EMPTY,
        message: '上传文件不能为空',
      });
    }
    if (input.buffer.length > this.storage.maxFileSizeBytes) {
      const maxMb = Math.round(this.storage.maxFileSizeBytes / (1024 * 1024));
      throw new AppError({
        status: 413,
        code: ERROR_CODES.FILE_TOO_LARGE,
        message: `文件大小不能超过 ${maxMb} MB`,
      });
    }
    assertFileSignature(mimeType, input.buffer);

    const now = new Date();
    const year = String(now.getUTCFullYear());
    const month = String(now.getUTCMonth() + 1).padStart(2, '0');
    const ext = sanitizeExtension(input.originalName);
    const storageKey = `${year}/${month}/${randomUUID()}${ext}`;
    const sha256 = createHash('sha256').update(input.buffer).digest('hex');

    const category = inferCategory(mimeType, input.category);
    const fingerprint = createHash('sha256')
      .update(JSON.stringify([input.originalName, mimeType, category, sha256]))
      .digest('hex');
    const completed = await this.dataSource.transaction(async (manager) => {
      const repository = this.repo(manager);
      let hasWrittenFile = false;
      // AI modified: a receipt insert can roll back metadata after the content was written.
      try {
        return await completeWrite(
          manager,
          input.uploaderId,
          'upload-file',
          input.operationId,
          fingerprint,
          async (id) => {
            const existing = await repository.findOneBy({ id });
            return existing ? toDto(existing) : null;
          },
          async () => {
            await this.uploadDriver.put(storageKey, input.buffer, mimeType);
            hasWrittenFile = true;
            const entity = repository.create({
              storageDriver: this.uploadDriver.name,
              storageKey,
              originalName: input.originalName.slice(0, 255) || 'untitled',
              mimeType,
              sizeBytes: String(input.buffer.length),
              sha256,
              category,
              uploaderId: input.uploaderId,
              uploaderName: input.uploaderName,
            });
            const saved = await repository.save(entity);
            return toDto(saved);
          },
        );
      } catch (error) {
        if (hasWrittenFile)
          await this.uploadDriver.delete(storageKey).catch(() => undefined);
        throw error;
      }
    });
    return completed.saved;
  }

  async listFiles(
    query: StoredFileListQuery,
    allowedIds?: readonly string[],
  ): Promise<StoredFileListResult> {
    const qb = this.repo().createQueryBuilder('file');
    if (allowedIds)
      qb.andWhere('file.uploader_id=ANY(:allowedIds)', { allowedIds });

    // AI modified: filter before pagination, including references hidden by directory permissions.
    if (query.id) qb.andWhere('file.id::text = :id', { id: query.id });
    if (query.kind === 'document')
      qb.andWhere(
        "(file.mime_type LIKE 'text/%' OR file.mime_type IN ('application/pdf','application/json') OR file.mime_type LIKE 'application/vnd.openxmlformats%')",
      );
    else if (query.kind)
      qb.andWhere("split_part(file.mime_type,'/',1)=:kind", {
        kind: query.kind,
      });
    if (query.usage)
      qb.andWhere(
        (query.usage === 'unused' ? 'NOT ' : '') +
          'EXISTS (SELECT 1 FROM resource_references r WHERE r.file_id = file.id)',
      );
    const keyword = query.keyword?.trim();
    if (keyword) {
      qb.andWhere(
        "(file.original_name ILIKE :pattern ESCAPE '\\' OR file.uploader_name ILIKE :pattern ESCAPE '\\' OR file.mime_type ILIKE :pattern ESCAPE '\\')",
        { pattern: `%${escapeLikePattern(keyword)}%` },
      );
    }

    const category = query.category?.trim();
    if (category) {
      qb.andWhere('file.category = :category', { category });
    }

    const mimePrefix = query.mimePrefix?.trim();
    if (mimePrefix) {
      qb.andWhere("file.mime_type LIKE :mimePrefix ESCAPE '\\'", {
        mimePrefix: `${escapeLikePattern(mimePrefix)}%`,
      });
    }

    const skip = (query.page - 1) * query.pageSize;
    qb.orderBy('file.created_at', 'DESC')
      .addOrderBy('file.id', 'ASC')
      .skip(skip)
      .take(query.pageSize);

    const [rows, total] = await qb.getManyAndCount();
    return {
      records: await this.includeUsage(rows),
      total,
    };
  }

  private async includeUsage(rows: StoredFileEntity[]) {
    const counts = await this.dataSource.query<{ id: string; count: number }[]>(
      'SELECT file_id AS id, COUNT(*)::int AS count FROM resource_references WHERE file_id=ANY($1) GROUP BY file_id',
      [rows.map((row) => row.id)],
    );
    const usage = new Map(counts.map((row) => [row.id, row.count]));
    return rows.map((row) => ({
      ...toDto(row),
      referenceCount: usage.get(row.id) ?? 0,
    }));
  }

  // AI modified: stable keyset traversal prevents inserts shifting later export pages.
  async exportPage(allowed: readonly string[] | undefined, cursor?: string) {
    const query = this.repo()
      .createQueryBuilder('f')
      .select([
        'f.id',
        'f.originalName',
        'f.mimeType',
        'f.sizeBytes',
        'f.uploaderId',
      ])
      .orderBy('f.id', 'ASC')
      .take(250);
    if (allowed) query.andWhere('f.uploader_id=ANY(:allowed)', { allowed });
    if (cursor) query.andWhere('f.id>:cursor', { cursor });
    const total = cursor ? undefined : await query.getCount();
    const rows = (await query.getMany()).map(
      ({ id, originalName, mimeType, sizeBytes, uploaderId }) => ({
        id,
        originalName,
        mimeType,
        sizeBytes: Number(sizeBytes),
        uploaderId,
      }),
    );
    return { rows, total };
  }
  async summary(allowed?: readonly string[]) {
    const [summary] = await this.dataSource.query<
      { total: number; bytes: number; unused: number }[]
    >(
      `SELECT count(*)::int AS total,coalesce(sum(size_bytes),0)::float8 AS bytes,count(*) FILTER (WHERE NOT EXISTS(SELECT 1 FROM resource_references r WHERE r.file_id=f.id))::int AS unused FROM stored_files f WHERE ($1::uuid[] IS NULL OR uploader_id=ANY($1))`,
      [allowed ?? null],
    );
    return summary!;
  }

  async references(id: string, allowed?: readonly string[]) {
    const file = await this.repo().findOneBy({ id });
    if (
      !file ||
      (allowed && (!file.uploaderId || !allowed.includes(file.uploaderId)))
    )
      throw new AppError({
        status: 404,
        code: ERROR_CODES.FILE_NOT_FOUND,
        message: '文件不存在',
      });
    return this.dataSource.query<
      { kind: string; sourceId: string; label: string }[]
    >(
      'SELECT kind,source_id AS "sourceId",label FROM resource_references WHERE file_id=$1',
      [id],
    );
  }

  async requireAvatarImage(id: string): Promise<void> {
    const file = isUuid(id)
      ? await this.repo().findOne({ select: { mimeType: true }, where: { id } })
      : null;
    if (
      !file ||
      !ALLOWED_MIME_SET.has(file.mimeType) ||
      !file.mimeType.startsWith('image/')
    ) {
      throw new AppError({
        status: 400,
        code: ERROR_CODES.INVALID_AVATAR_FILE,
        message: '请选择已上传的图片作为头像',
      });
    }
  }

  async getFileContent(
    id: string,
    allowedIds?: readonly string[],
  ): Promise<StoredFileContentResult> {
    if (!isUuid(id)) {
      throw new AppError({
        status: 404,
        code: ERROR_CODES.FILE_NOT_FOUND,
        message: '文件不存在',
      });
    }
    const entity = await this.repo().findOne({ where: { id } });
    if (!entity) {
      throw new AppError({
        status: 404,
        code: ERROR_CODES.FILE_NOT_FOUND,
        message: '文件不存在',
      });
    }
    if (
      allowedIds &&
      (!entity.uploaderId || !allowedIds.includes(entity.uploaderId))
    )
      throw new AppError({
        status: 403,
        code: ERROR_CODES.DATA_SCOPE_DENIED,
        message: '无权访问此文件',
      });
    return {
      file: toDto(entity),
      stream: await this.driverFor(entity.storageDriver).getStream(
        entity.storageKey,
      ),
    };
  }

  async deleteFile(
    id: string,
    allowedIds?: readonly string[],
  ): Promise<StoredFileDto> {
    if (!isUuid(id)) {
      throw new AppError({
        status: 404,
        code: ERROR_CODES.FILE_NOT_FOUND,
        message: '文件不存在',
      });
    }
    // AI modified: serialize delete with reference writers before touching object storage.
    return this.dataSource.transaction(async (manager) => {
      const entity = await this.repo(manager).findOne({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!entity) {
        throw new AppError({
          status: 404,
          code: ERROR_CODES.FILE_NOT_FOUND,
          message: '文件不存在',
        });
      }
      if (
        allowedIds &&
        (!entity.uploaderId || !allowedIds.includes(entity.uploaderId))
      )
        throw new AppError({
          status: 403,
          code: ERROR_CODES.DATA_SCOPE_DENIED,
          message: '无权访问此文件',
        });
      const refs = await manager.query<unknown[]>(
        'SELECT 1 FROM resource_references WHERE file_id=$1 LIMIT 1',
        [id],
      );
      if (refs.length)
        throw new AppError({
          status: 409,
          code: ERROR_CODES.FILE_IN_USE,
          message: '资源已被引用，请先解除引用',
        });
      // AI modified: a transient store failure must leave metadata available for a retry.
      await this.driverFor(entity.storageDriver).delete(entity.storageKey);
      await this.repo(manager).delete({ id });
      return toDto(entity);
    });
  }
}

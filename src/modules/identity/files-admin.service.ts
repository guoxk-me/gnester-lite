import { ERROR_CODES } from '../../common/error-codes.js';
import { Inject, Injectable } from '@nestjs/common';
import { AppError } from '../../common/app-error.js';
import { AuditService } from '../audit/audit.service.js';
import { FilesService } from '../files/files.service.js';
import type {
  StoredFileContentResult,
  StoredFileRecord,
  StoredFileListQuery,
  StoredFileListResult,
} from '../files/files.types.js';
import { SettingsService } from '../settings/settings.service.js';
import { ALLOWED_FILE_MIME_TYPES } from '../files/files.types.js';
import type { AuthenticatedPrincipal } from './identity.types.js';
import { DataScopeService } from './data-scope.service.js';

@Injectable()
export class FilesAdminService {
  constructor(
    @Inject(FilesService) private readonly files: FilesService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(DataScopeService) private readonly dataScope: DataScopeService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  defaultUploadPolicy(): { maxFileSizeMb: number; allowedMimeTypes: string[] } {
    return {
      maxFileSizeMb: this.files.getMaxFileSizeBytes() / 1048576,
      allowedMimeTypes: [...ALLOWED_FILE_MIME_TYPES],
    };
  }
  async uploadPolicy() {
    const defaults = this.defaultUploadPolicy();
    const policy = await this.settings.readGroup('upload', defaults);
    return {
      maxFileSizeMb: Math.min(policy.maxFileSizeMb, defaults.maxFileSizeMb),
      allowedMimeTypes: defaults.allowedMimeTypes.filter((mime) =>
        policy.allowedMimeTypes.includes(mime),
      ),
    };
  }

  async uploadFile(
    input: {
      readonly operationId?: string;
      readonly originalName: string;
      readonly mimeType: string;
      readonly buffer: Buffer;
      readonly category?: string;
    },
    principal: AuthenticatedPrincipal,
  ): Promise<StoredFileRecord> {
    const policy = await this.uploadPolicy();
    if (!policy.allowedMimeTypes.includes(input.mimeType.toLowerCase()))
      throw new AppError({
        status: 400,
        code: ERROR_CODES.FILE_TYPE_NOT_ALLOWED,
        message: '系统设置不允许此文件类型',
      });
    if (input.buffer.length > policy.maxFileSizeMb * 1048576)
      throw new AppError({
        status: 413,
        code: ERROR_CODES.FILE_TOO_LARGE,
        message: '文件超过系统设置的上传上限',
      });
    return this.files.uploadFile({
      operationId: input.operationId,
      originalName: input.originalName,
      mimeType: input.mimeType,
      buffer: input.buffer,
      category: input.category,
      uploaderId: principal.user.id,
      uploaderName: principal.user.displayName,
    });
  }

  async listStoredFiles(
    query: StoredFileListQuery,
    actor: AuthenticatedPrincipal,
  ): Promise<StoredFileListResult> {
    return this.files.listFiles(
      query,
      (await this.dataScope.resolveDataScope(actor)).userIds,
    );
  }

  async summary(actor: AuthenticatedPrincipal) {
    return this.files.summary(
      (await this.dataScope.resolveDataScope(actor)).userIds,
    );
  }
  async references(id: string, actor: AuthenticatedPrincipal) {
    const sources = await this.files.references(
      id,
      (await this.dataScope.resolveDataScope(actor)).userIds,
    );
    // AI modified: never disclose another profile to file-only administrators.
    return sources.map((source) =>
      source.kind === 'avatar' &&
      !actor.isSuperAdmin &&
      source.sourceId !== actor.user.id
        ? { kind: 'avatar', sourceId: '', label: '' }
        : source,
    );
  }
  async getStoredFileContent(
    id: string,
    actor: AuthenticatedPrincipal,
  ): Promise<StoredFileContentResult> {
    return this.files.getFileContent(
      id,
      (await this.dataScope.resolveDataScope(actor)).userIds,
    );
  }

  async deleteStoredFile(
    id: string,
    actor: AuthenticatedPrincipal,
  ): Promise<void> {
    const deleted = await this.files.deleteFile(
      id,
      (await this.dataScope.resolveDataScope(actor)).userIds,
    );
    await this.audit.recordBestEffort({
      actorUserId: actor.user.id,
      actorUsername: actor.user.username,
      actorDisplayName: actor.user.displayName,
      action: 'admin.file_deleted',
      targetType: 'file',
      targetId: deleted.id,
      targetLabel: deleted.originalName,
      status: 'success',
      ipAddress: actor.session.ipAddress,
      userAgent: actor.session.userAgent,
      detail: {
        mimeType: deleted.mimeType,
        sizeBytes: deleted.sizeBytes,
        sha256: deleted.sha256,
      },
    });
  }
}

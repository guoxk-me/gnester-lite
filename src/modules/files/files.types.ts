import type { Readable } from 'node:stream';

export const ALLOWED_FILE_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'audio/mpeg',
  'audio/flac',
  'audio/wav',
  'video/mp4',
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/json',
  'application/zip',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
] as const;

export const FILE_CATEGORIES = ['general', 'image', 'document'] as const;
export type FileCategory = (typeof FILE_CATEGORIES)[number];

export interface StorageDriver {
  readonly name: 'local' | 's3';
  put(key: string, buffer: Buffer, mimeType: string): Promise<void>;
  getStream(key: string): Promise<Readable>;
  delete(key: string): Promise<void>;
}

export interface StoredFileDto {
  readonly id: string;
  readonly storageDriver: string;
  readonly originalName: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly sha256: string;
  readonly category: string;
  readonly uploaderId: string | null;
  readonly uploaderName: string;
  readonly url: string;
  readonly downloadUrl: string;
  readonly createdAt: string;
}

export interface StoredFileListQuery {
  readonly keyword?: string;
  readonly category?: string;
  readonly kind?: string;
  readonly usage?: string;
  readonly id?: string;
  readonly mimePrefix?: string;
  readonly page: number;
  readonly pageSize: number;
}

export interface StoredFileListResult {
  readonly records: readonly StoredFileDto[];
  readonly total: number;
}

export interface UploadStoredFileInput {
  readonly operationId?: string;
  readonly originalName: string;
  readonly mimeType: string;
  readonly buffer: Buffer;
  readonly category?: string;
  readonly uploaderId: string | null;
  readonly uploaderName: string;
}

export interface StoredFileContentResult {
  readonly file: StoredFileDto;
  readonly stream: Readable;
}

import { ERROR_CODES } from '../../common/error-codes.js';
import { AppError } from '../../common/app-error.js';
import { mkdir, open, unlink, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import type { Readable } from 'node:stream';
import type { StorageDriver } from './files.types.js';

export class LocalDiskStorageDriver implements StorageDriver {
  readonly name = 'local' as const;
  private readonly baseDir: string;

  constructor(localDir: string) {
    this.baseDir = resolve(localDir);
  }

  private resolveSafePath(key: string): string {
    const normalized = resolve(this.baseDir, key);
    if (
      normalized !== this.baseDir &&
      !normalized.startsWith(`${this.baseDir}${sep}`)
    ) {
      throw new Error(`Unsafe storage key: ${key}`);
    }
    return normalized;
  }

  async put(key: string, buffer: Buffer): Promise<void> {
    const targetPath = this.resolveSafePath(key);
    await mkdir(dirname(targetPath), { recursive: true });
    await writeFile(targetPath, buffer);
  }

  async getStream(key: string): Promise<Readable> {
    try {
      // AI modified: detect missing content before sending response headers.
      const file = await open(this.resolveSafePath(key), 'r');
      return file.createReadStream();
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT')
        throw new AppError({
          status: 404,
          code: ERROR_CODES.FILE_NOT_FOUND,
          message: '文件内容不存在',
        });
      throw error;
    }
  }

  async delete(key: string): Promise<void> {
    const targetPath = this.resolveSafePath(key);
    try {
      await unlink(targetPath);
    } catch (error) {
      if (
        error instanceof Error &&
        'code' in error &&
        error.code === 'ENOENT'
      ) {
        return;
      }
      throw error;
    }
  }
}

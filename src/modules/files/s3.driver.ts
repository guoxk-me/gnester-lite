import { ERROR_CODES } from '../../common/error-codes.js';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { Readable } from 'node:stream';
import { AppError } from '../../common/app-error.js';
import type { S3StorageConfiguration } from '../../config/configuration.js';
import type { StorageDriver } from './files.types.js';

export class S3StorageDriver implements StorageDriver {
  readonly name = 's3' as const;
  constructor(
    private readonly client: S3Client,
    private readonly bucket: string,
  ) {}

  static connect(connection: S3StorageConfiguration) {
    const client = new S3Client({
      credentials: {
        accessKeyId: connection.accessKeyId,
        secretAccessKey: connection.secretAccessKey,
      },
      region: connection.region,
      endpoint: connection.endpoint,
      forcePathStyle: connection.forcePathStyle,
    });
    return new S3StorageDriver(client, connection.bucket);
  }

  close() {
    this.client.destroy();
  }

  async put(key: string, buffer: Buffer, mimeType: string): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: buffer,
        ContentType: mimeType,
      }),
    );
  }

  async getStream(key: string): Promise<Readable> {
    try {
      const object = await this.client.send(
        new GetObjectCommand({ Bucket: this.bucket, Key: key }),
      );
      // AI modified: pipe the SDK's Node stream directly through the existing authenticated content route.
      if (!(object.Body instanceof Readable))
        throw new Error('Object storage returned no readable body');
      return object.Body;
    } catch (error) {
      if (error instanceof Error && error.name === 'NoSuchKey') {
        throw new AppError({
          status: 404,
          code: ERROR_CODES.FILE_NOT_FOUND,
          message: '文件内容不存在',
        });
      }
      throw error;
    }
  }

  async delete(key: string): Promise<void> {
    await this.client.send(
      new DeleteObjectCommand({ Bucket: this.bucket, Key: key }),
    );
  }
}

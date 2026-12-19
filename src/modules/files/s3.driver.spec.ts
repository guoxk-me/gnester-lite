import { Test } from '@nestjs/testing';
import { getConfigToken } from '@nestjs/config';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { StoredFileEntity } from './stored-file.entity.js';
import { FilesService } from './files.service.js';
import { Readable } from 'node:stream';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { S3StorageDriver } from './s3.driver.js';

it('uses the configured bucket and streams the SDK response without buffering', async () => {
  const client = new S3Client({ region: 'us-east-1' });
  const stream = Readable.from('sample');
  const send = vi
    .spyOn(client, 'send')
    .mockImplementation(async () => ({ Body: stream }));
  const driver = new S3StorageDriver(client, 'sample-bucket');
  const content = Buffer.from('sample');
  try {
    await driver.put('text-key', content, 'text/plain');
    expect(send.mock.calls[0]?.[0]).toBeInstanceOf(PutObjectCommand);
    expect(send.mock.calls[0]?.[0].input).toMatchObject({
      Bucket: 'sample-bucket',
      Key: 'text-key',
      Body: content,
      ContentType: 'text/plain',
    });
    expect(await driver.getStream('text-key')).toBe(stream);
    expect(send.mock.calls[1]?.[0]).toBeInstanceOf(GetObjectCommand);
    await driver.delete('text-key');
    expect(send.mock.calls[2]?.[0]).toBeInstanceOf(DeleteObjectCommand);
    send.mockRejectedValueOnce(
      Object.assign(new Error(), { name: 'NoSuchKey' }),
    );
    await expect(driver.getStream('missing')).rejects.toMatchObject({
      code: 'FILE_NOT_FOUND',
    });
    send.mockRejectedValueOnce(new Error('temporary storage failure'));
    await expect(driver.delete('text-key')).rejects.toThrow(
      'temporary storage failure',
    );
  } finally {
    client.destroy();
  }
});

it.each([false, true])(
  'honors the historical S3 bucket with local uploads (configured: %s)',
  async (hasBucket) => {
    const id = 'affadedd-b9b2-40d9-8940-610bf46327b5';
    const file = {
      id,
      storageDriver: 's3',
      storageKey: 'historical',
      createdAt: new Date(),
    };
    const storage = {
      driver: 'local',
      localDir: 'uploads',
      s3: hasBucket
        ? {
            bucket: 'history',
            region: 'us-east-1',
            accessKeyId: 'sample',
            secretAccessKey: 'sample',
            forcePathStyle: false,
          }
        : undefined,
    };
    const module = await Test.createTestingModule({
      providers: [
        FilesService,
        { provide: DataSource, useValue: {} },
        {
          provide: getRepositoryToken(StoredFileEntity),
          useValue: { findOne: async () => file },
        },
        { provide: getConfigToken('storage'), useValue: storage },
      ],
    }).compile();
    const stream = Readable.from('old');
    const send = vi
      .spyOn(S3Client.prototype, 'send')
      .mockImplementation(async () => ({ Body: stream }));
    const destroy = vi.spyOn(S3Client.prototype, 'destroy');
    try {
      await module.init();
      const files = module.get(FilesService);
      expect(files.storageDriver).toBe('local');
      if (hasBucket) {
        expect((await files.getFileContent(id)).stream).toBe(stream);
        expect(send.mock.calls[0]?.[0].input).toMatchObject({
          Bucket: 'history',
          Key: 'historical',
        });
      } else {
        await expect(files.getFileContent(id)).rejects.toMatchObject({
          status: 503,
          code: 'FILE_STORAGE_UNAVAILABLE',
        });
        expect(send).not.toHaveBeenCalled();
      }
    } finally {
      await module.close();
      send.mockRestore();
      const closed = destroy.mock.calls.length;
      destroy.mockRestore();
      expect(closed).toBe(hasBucket ? 1 : 0);
    }
  },
);

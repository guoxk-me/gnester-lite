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

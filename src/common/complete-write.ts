import { ERROR_CODES } from './error-codes.js';
import type { EntityManager } from 'typeorm';
import { AppError } from './app-error.js';
import { CompletedWrite } from './completed-write.entity.js';

export function readOperationId(
  header: string | undefined,
): string | undefined {
  if (header === undefined) return undefined;
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      header,
    )
  ) {
    throw new AppError({
      status: 400,
      code: ERROR_CODES.INVALID_OPERATION_ID,
      message: '操作标识须为 UUID v4',
    });
  }
  return header.toLowerCase();
}

// AI modified: serialize identical operations until both the resource and receipt commit.
export async function completeWrite<T extends { id: string }>(
  manager: EntityManager,
  accountId: string | null,
  operation: 'publish-announcement' | 'upload-file',
  operationId: string | undefined,
  fingerprint: string,
  read: (id: string) => Promise<T | null>,
  write: () => Promise<T>,
): Promise<{ saved: T; created: boolean }> {
  if (!operationId || !accountId)
    return { saved: await write(), created: true };
  const { receipt, scope, receipts } = await lockReceipt(
    manager,
    accountId,
    operation,
    operationId,
    fingerprint,
  );
  if (receipt) {
    const saved = receipt.resourceId ? await read(receipt.resourceId) : null;
    if (!saved)
      throw new AppError({
        status: 410,
        code: ERROR_CODES.OPERATION_RESOURCE_REMOVED,
        message: '原操作已完成，对应记录已删除',
      });
    return { saved, created: false };
  }
  const saved = await write();
  await receipts.insert({ ...scope, fingerprint, resourceId: saved.id });
  return { saved, created: true };
}

// AI modified: resource and bulk writes share the transaction lock and payload conflict check.
async function lockReceipt(
  manager: EntityManager,
  accountId: string,
  operation: string,
  operationId: string,
  fingerprint: string,
) {
  const scope = { accountId, operation, operationId };
  await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
    JSON.stringify(scope),
  ]);
  const receipts = manager.getRepository(CompletedWrite);
  const receipt = await receipts.findOneBy(scope);
  if (receipt) {
    if (receipt.fingerprint !== fingerprint)
      throw new AppError({
        status: 409,
        code: ERROR_CODES.OPERATION_CONTENT_CHANGED,
        message: '该操作标识已用于不同内容',
      });
  }
  return { scope, receipt, receipts };
}

export async function completeOperation<T extends Record<string, unknown>>(
  manager: EntityManager,
  accountId: string,
  operation: 'transfer-members',
  operationId: string | undefined,
  fingerprint: string,
  write: () => Promise<T>,
) {
  if (!operationId) return { saved: await write(), created: true };
  const { scope, receipt, receipts } = await lockReceipt(
    manager,
    accountId,
    operation,
    operationId,
    fingerprint,
  );
  if (receipt?.result) return { saved: receipt.result as T, created: false };
  const saved = await write();
  await receipts
    .createQueryBuilder()
    .insert()
    .values({ ...scope, fingerprint, result: () => ':saved' })
    .setParameter('saved', saved)
    .execute();
  return { saved, created: true };
}

import { ERROR_CODES } from '../../common/error-codes.js';
import { AppError } from '../../common/app-error.js';

function invalid(message: string, field?: string): never {
  throw new AppError({
    status: 400,
    code: ERROR_CODES.INVALID_IMPORT,
    message,
    fieldErrors: field ? { [field]: message } : undefined,
  });
}
export function importText(
  row: Record<string, unknown>,
  key: string,
  length: number,
  required = true,
) {
  const cell = row[key] ?? '';
  if (
    typeof cell !== 'string' ||
    cell.trim().length > length ||
    (required && !cell.trim())
  )
    invalid('字段为空或超出长度：' + key, key);
  return cell.trim();
}
export function importEnabled(row: Record<string, unknown>) {
  if (row.enabled === undefined || row.enabled === '') return true;
  if (typeof row.enabled !== 'boolean')
    invalid('启用状态须为布尔值', 'enabled');
  return row.enabled;
}
export interface IssuedCredential {
  username: string;
  temporaryPassword: string;
  tempPasswordExpiresAt: string;
}
export async function importRows(
  body: unknown,
  key: string,
  create: (row: Record<string, unknown>) => Promise<IssuedCredential | void>,
) {
  const rows =
    body && typeof body === 'object' && 'rows' in body ? body.rows : null;
  if (!Array.isArray(rows) || !rows.length || rows.length > 500)
    invalid('每次须提交 1–500 行');
  const errors: { rowNumber: number; field?: string; message: string }[] = [];
  const credentials: IssuedCredential[] = [];
  const seen = new Set<string>();
  for (const [index, entry] of rows.entries()) {
    const row: Record<string, unknown> =
      entry && typeof entry === 'object' && !Array.isArray(entry) ? entry : {};
    const rowNumber =
      typeof row.rowNumber === 'number' &&
      Number.isSafeInteger(row.rowNumber) &&
      row.rowNumber >= 2
        ? row.rowNumber
        : index + 2;
    try {
      const raw = importText(row, key, 64);
      const unique = key === 'username' ? raw.toLowerCase() : raw;
      if (seen.has(unique)) invalid('文件内存在重复值', key);
      const credential = await create(row);
      seen.add(unique);
      if (credential) credentials.push(credential);
    } catch (error) {
      if (error instanceof AppError && error.getStatus() < 500) {
        errors.push({
          rowNumber,
          field: Object.keys(error.fieldErrors ?? {})[0],
          message: error.safeMessage,
        });
      } else if (
        error &&
        typeof error === 'object' &&
        'code' in error &&
        error.code === '23505'
      ) {
        errors.push({ rowNumber, field: key, message: '记录已存在' });
      } else throw error;
    }
  }
  return {
    total: rows.length,
    created: rows.length - errors.length,
    failed: errors.length,
    errors,
    ...(credentials.length ? { credentials } : {}),
  };
}

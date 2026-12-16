import { AppError } from '../../common/app-error.js';
import { ERROR_CODES } from '../../common/error-codes.js';

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG_SIGNATURE = [0xff, 0xd8, 0xff];
const PDF_SIGNATURE = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-
const GIF87A_SIGNATURE = [0x47, 0x49, 0x46, 0x38, 0x37, 0x61];
const GIF89A_SIGNATURE = [0x47, 0x49, 0x46, 0x38, 0x39, 0x61];
const RIFF_SIGNATURE = [0x52, 0x49, 0x46, 0x46];
const WEBP_SIGNATURE = [0x57, 0x45, 0x42, 0x50];
const ZIP_SIGNATURES = [
  [0x50, 0x4b, 0x03, 0x04],
  [0x50, 0x4b, 0x05, 0x06],
  [0x50, 0x4b, 0x07, 0x08],
] as const;

const ZIP_BASED_MIME_TYPES = new Set([
  'application/zip',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
]);

const utf8Decoder = new TextDecoder('utf-8', { fatal: true });

function matchesAt(
  buffer: Buffer,
  signature: readonly number[],
  offset = 0,
): boolean {
  if (buffer.length < offset + signature.length) return false;
  for (let i = 0; i < signature.length; i += 1) {
    if (buffer[offset + i] !== signature[i]) return false;
  }
  return true;
}

export function matchesFileSignature(
  mimeType: string,
  buffer: Buffer,
): boolean {
  if (!buffer.length) return false;
  switch (mimeType) {
    case 'image/png':
      return matchesAt(buffer, PNG_SIGNATURE);
    case 'image/jpeg':
      return matchesAt(buffer, JPEG_SIGNATURE);
    case 'image/webp':
      return (
        matchesAt(buffer, RIFF_SIGNATURE, 0) &&
        matchesAt(buffer, WEBP_SIGNATURE, 8)
      );
    case 'image/gif':
      return (
        matchesAt(buffer, GIF87A_SIGNATURE) ||
        matchesAt(buffer, GIF89A_SIGNATURE)
      );
    // AI modified: reject renamed uploads before enabling native media preview.
    case 'audio/mpeg':
      return (
        matchesAt(buffer, [73, 68, 51]) ||
        (buffer.length > 3 && buffer[0] === 255 && (buffer[1]! & 0xe6) === 0xe2)
      );
    case 'audio/flac':
      return matchesAt(buffer, [102, 76, 97, 67]);
    case 'audio/wav':
      return (
        matchesAt(buffer, RIFF_SIGNATURE) &&
        matchesAt(buffer, [87, 65, 86, 69], 8)
      );
    case 'video/mp4':
      return (
        matchesAt(buffer, [102, 116, 121, 112], 4) &&
        /^(isom|iso[2-9]|mp4[12]|avc1|M4V )$/.test(
          buffer.toString('ascii', 8, 12),
        )
      );
    case 'application/pdf':
      return matchesAt(buffer, PDF_SIGNATURE);
    case 'text/plain':
    case 'text/csv':
      return !buffer.includes(0);
    case 'application/json': {
      if (buffer.includes(0)) return false;
      try {
        JSON.parse(utf8Decoder.decode(buffer));
        return true;
      } catch {
        return false;
      }
    }
    default:
      if (ZIP_BASED_MIME_TYPES.has(mimeType)) {
        return ZIP_SIGNATURES.some((sig) => matchesAt(buffer, sig));
      }
      return false;
  }
}

export function assertFileSignature(mimeType: string, buffer: Buffer): void {
  if (!matchesFileSignature(mimeType, buffer)) {
    throw new AppError({
      status: 400,
      code: ERROR_CODES.FILE_TYPE_NOT_ALLOWED,
      message: '文件内容与声明的文件类型不匹配',
    });
  }
}

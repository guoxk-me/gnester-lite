import { describe, expect, it } from 'vitest';
import { assertFileSignature, matchesFileSignature } from './file-signature.js';

describe('file signature validation', () => {
  it.each([
    ['audio/mpeg', 'ID3\x04\x00'],
    ['audio/flac', 'fLaC'],
    ['audio/wav', 'RIFF\x01\x00\x00\x00WAVE'],
    ['video/mp4', '\x00\x00\x00\x18ftypisom'],
  ])('checks the declared media container for %s', (mime, signature) => {
    expect(matchesFileSignature(mime, Buffer.from(signature, 'latin1'))).toBe(
      true,
    );
    expect(matchesFileSignature(mime, Buffer.from('<html>'))).toBe(false);
  });
  it('accepts valid binary and text signatures for allowed MIME types', () => {
    expect(
      matchesFileSignature(
        'image/png',
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]),
      ),
    ).toBe(true);
    expect(
      matchesFileSignature(
        'image/jpeg',
        Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]),
      ),
    ).toBe(true);
    expect(
      matchesFileSignature(
        'image/webp',
        Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 ', 'latin1'),
      ),
    ).toBe(true);
    expect(
      matchesFileSignature(
        'image/gif',
        Buffer.from(
          'R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==',
          'base64',
        ),
      ),
    ).toBe(true);
    expect(
      matchesFileSignature('application/pdf', Buffer.from('%PDF-1.7\n')),
    ).toBe(true);
    expect(
      matchesFileSignature(
        'application/zip',
        Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]),
      ),
    ).toBe(true);
    expect(
      matchesFileSignature(
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]),
      ),
    ).toBe(true);
    expect(
      matchesFileSignature('text/plain', Buffer.from('hello world', 'utf8')),
    ).toBe(true);
    expect(
      matchesFileSignature('text/csv', Buffer.from('a,b\n1,2\n', 'utf8')),
    ).toBe(true);
    expect(
      matchesFileSignature('application/json', Buffer.from('{"ok":true}')),
    ).toBe(true);
  });

  it('rejects mismatched or spoofed payloads with FILE_TYPE_NOT_ALLOWED', () => {
    expect(() =>
      assertFileSignature(
        'image/png',
        Buffer.from('<script>alert(1)</script>'),
      ),
    ).toThrow(
      expect.objectContaining({
        status: 400,
        code: 'FILE_TYPE_NOT_ALLOWED',
      }),
    );
    expect(matchesFileSignature('image/jpeg', Buffer.from('not-a-jpeg'))).toBe(
      false,
    );
    expect(
      matchesFileSignature('application/pdf', Buffer.from('<html></html>')),
    ).toBe(false);
    expect(
      matchesFileSignature('application/json', Buffer.from('<html/>')),
    ).toBe(false);
    expect(
      matchesFileSignature('text/plain', Buffer.from([0x68, 0x69, 0x00, 0x21])),
    ).toBe(false);
  });
});

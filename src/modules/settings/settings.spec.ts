import { describe, expect, it } from 'vitest';
import {
  siteDefaults,
  securityDefaults,
  validateSettings,
} from './settings.types.js';
const defaults = {
  site: siteDefaults,
  security: securityDefaults,
  upload: { maxFileSizeMb: 1.5, allowedMimeTypes: ['image/png'] },
};
describe('system policy boundaries', () => {
  it('accepts installation defaults including a fractional storage limit', () =>
    expect(validateSettings(defaults, defaults)).toEqual(defaults));
  it.each([
    { security: { ...securityDefaults, passwordMinLength: 7 } },
    {
      security: {
        ...securityDefaults,
        requirePasswordChangeOnFirstLogin: false,
      },
    },
    { upload: { ...defaults.upload, maxFileSizeMb: 2 } },
    { upload: { ...defaults.upload, allowedMimeTypes: ['text/html'] } },
    { site: { ...siteDefaults, logoUrl: 'data:image/png;base64,YWJj' } },
  ])('rejects out-of-policy input', (change) =>
    expect(() =>
      validateSettings({ ...defaults, ...change }, defaults),
    ).toThrow(),
  );
});

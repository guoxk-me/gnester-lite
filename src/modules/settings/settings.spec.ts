import { describe, expect, it } from 'vitest';
import {
  applySettingsChanges,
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
    {},
    { site: {} },
    { site: null },
    { site: { unknown: 1 } },
    { unknown: {} },
  ])('rejects an empty or unknown settings patch', (patch) =>
    expect(() =>
      applySettingsChanges(patch, structuredClone(defaults)),
    ).toThrow(
      expect.objectContaining({ code: 'VALIDATION_FAILED', status: 400 }),
    ),
  );
  it('trims the optional label and defaults legacy watermark fields', () => {
    const { watermarkText, watermarkEnabled, ...legacySite } = siteDefaults;
    expect(
      validateSettings({ ...defaults, site: legacySite }, defaults).site,
    ).toMatchObject({ watermarkText, watermarkEnabled });
    expect(
      validateSettings(
        {
          ...defaults,
          site: {
            ...legacySite,
            watermarkText: '  Team  ',
            watermarkEnabled: true,
          },
        },
        defaults,
      ).site,
    ).toMatchObject({ watermarkText: 'Team', watermarkEnabled: true });
  });
  it.each([
    ['watermarkText', 'Internal\u0000Corp'],
    ['siteName', 'App\nLine2'],
    ['siteEdition', '\tLite'],
    ['footerText', 'end\u007f'],
  ])('rejects control characters in %s', (field, label) => {
    expect(() =>
      validateSettings(
        { ...defaults, site: { ...siteDefaults, [field]: label } },
        defaults,
      ),
    ).toThrow(
      expect.objectContaining({ code: 'VALIDATION_FAILED', status: 400 }),
    );
  });
  it.each([
    { site: { ...siteDefaults, watermarkEnabled: 'true' } },
    { site: { ...siteDefaults, watermarkEnabled: null } },
    { site: { ...siteDefaults, watermarkText: null } },
    { site: { ...siteDefaults, watermarkText: 'x'.repeat(65) } },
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

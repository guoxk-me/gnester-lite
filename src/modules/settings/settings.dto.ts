import { ApiProperty, PartialType } from '@nestjs/swagger';

export class SiteSettingsDto {
  @ApiProperty({ type: String })
  siteName!: string;
  @ApiProperty({ type: String })
  siteEdition!: string;
  @ApiProperty({ type: String })
  siteDescription!: string;
  @ApiProperty({ type: String })
  logoUrl!: string;
  @ApiProperty({ type: String })
  footerText!: string;
  @ApiProperty({ type: Boolean, default: false, required: false })
  watermarkEnabled?: boolean;
  @ApiProperty({ type: String, maxLength: 64, default: '', required: false })
  watermarkText?: string;
}

export class UploadPolicyDto {
  @ApiProperty({ type: Number })
  maxFileSizeMb!: number;
  @ApiProperty({ type: [String] })
  allowedMimeTypes!: string[];
}

export class PublicSettingsDto extends SiteSettingsDto {
  @ApiProperty({ type: () => UploadPolicyDto })
  upload!: UploadPolicyDto;
}

export class SecurityPolicyDto {
  @ApiProperty({ type: Number })
  sessionIdleTimeoutMinutes!: number;
  @ApiProperty({ type: Number })
  rememberMeDays!: number;
  @ApiProperty({ type: Number })
  passwordMinLength!: number;
  @ApiProperty({ type: Number })
  maxLoginFailures!: number;
}

export class SettingsDto {
  @ApiProperty({ type: () => SiteSettingsDto })
  site!: SiteSettingsDto;
  @ApiProperty({ type: () => SecurityPolicyDto })
  security!: SecurityPolicyDto;
  @ApiProperty({ type: () => UploadPolicyDto })
  upload!: UploadPolicyDto;
}

// AI modified: PATCH accepts any edited subset of fields within each settings group.
class SiteSettingsChangesDto extends PartialType(SiteSettingsDto) {}
class SecurityChangesDto extends PartialType(SecurityPolicyDto) {}
class UploadChangesDto extends PartialType(UploadPolicyDto) {}
export class SettingsChangesDto {
  @ApiProperty({ type: () => SiteSettingsChangesDto, required: false })
  site?: SiteSettingsChangesDto;
  @ApiProperty({ type: () => SecurityChangesDto, required: false })
  security?: SecurityChangesDto;
  @ApiProperty({ type: () => UploadChangesDto, required: false })
  upload?: UploadChangesDto;
}

export class SettingsBundleDto {
  @ApiProperty({ type: () => SettingsDto })
  settings!: SettingsDto;
  @ApiProperty({ type: () => SettingsDto })
  defaults!: SettingsDto;
}

import { ApiProperty, PartialType } from '@nestjs/swagger';

// AI modified: describe the HTTP payload independently of persistence and controller validation.
export class AuditLogDto {
  @ApiProperty({ type: String })
  id!: string;
  @ApiProperty({ type: String, nullable: true })
  actorUserId!: string | null;
  @ApiProperty({ type: String })
  actorUsername!: string;
  @ApiProperty({ type: String })
  actorDisplayName!: string;
  @ApiProperty({ type: String })
  action!: string;
  @ApiProperty({ type: String })
  targetType!: string;
  @ApiProperty({ type: String, nullable: true })
  targetId!: string | null;
  @ApiProperty({ type: String })
  targetLabel!: string;
  @ApiProperty({ enum: ['success', 'failure'] })
  status!: 'success' | 'failure';
  @ApiProperty({ type: String })
  ipAddress!: string;
  @ApiProperty({ type: String })
  userAgent!: string;
  @ApiProperty({ type: 'object', additionalProperties: true })
  detail!: Record<string, unknown>;
  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: string;
}

export class LoginFailuresDto {
  @ApiProperty({ type: String })
  userId!: string;
  @ApiProperty({ type: String })
  username!: string;
  @ApiProperty({ type: Number })
  failedCount!: number;
  @ApiProperty({ type: Boolean })
  locked!: boolean;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  unlocksAt!: string | null;
  @ApiProperty({ type: String, format: 'date-time' })
  lastFailedAt!: string;
  @ApiProperty({ type: String })
  lastIpAddress!: string;
}

export class LoginSecurityDto {
  @ApiProperty({ type: () => [LoginFailuresDto] })
  accounts!: LoginFailuresDto[];
  @ApiProperty({ type: Number })
  threshold!: number;
  @ApiProperty({ type: Number })
  lockedAccounts!: number;
  @ApiProperty({ type: Number })
  sourceIps!: number;
  @ApiProperty({ type: Number })
  failedAttempts!: number;
}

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

export class ActivityDayDto {
  @ApiProperty({ type: String, format: 'date' })
  date!: string;
  @ApiProperty({ type: Number })
  logins!: number;
  @ApiProperty({ type: Number })
  operations!: number;
}

export class DistributionDto {
  @ApiProperty({ type: String })
  category!: string;
  @ApiProperty({ type: Number })
  count!: number;
}

export class RoleDistributionDto {
  @ApiProperty({ type: String })
  roleCode!: string;
  @ApiProperty({ type: String })
  roleName!: string;
  @ApiProperty({ type: Number })
  count!: number;
}

export class DashboardDto {
  @ApiProperty({ enum: ['global', 'personal'] })
  scope!: 'global' | 'personal';
  @ApiProperty({ type: () => [ActivityDayDto] })
  activityTrend!: ActivityDayDto[];
  @ApiProperty({ type: () => [RoleDistributionDto] })
  roleDistribution!: RoleDistributionDto[];
  @ApiProperty({ type: () => [DistributionDto] })
  actionBreakdown!: DistributionDto[];
  @ApiProperty({ type: () => [DistributionDto] })
  deviceDistribution!: DistributionDto[];
}

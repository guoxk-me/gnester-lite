import {
  ApiProperty,
  ApiPropertyOptional,
  getSchemaPath,
} from '@nestjs/swagger';
import { PermissionGrantDto } from '../access/access.dto.js';
import { DATA_SCOPES, type DataScope } from '../access/access.types.js';

export class SessionUserDto {
  // AI modified: clients receive the role scope and its department selection in the session.
  @ApiProperty({ enum: DATA_SCOPES })
  dataScope!: DataScope;
  @ApiProperty({ type: [String] })
  customDeptIds!: readonly string[];
  @ApiProperty({ type: String })
  id!: string;
  @ApiProperty({ type: String })
  username!: string;
  @ApiProperty({ type: String })
  displayName!: string;
  @ApiProperty({ type: String, nullable: true })
  email!: string | null;
  @ApiProperty({ type: String, nullable: true })
  avatarUrl!: string | null;
  @ApiProperty({ type: String, nullable: true })
  departmentId!: string | null;
  @ApiProperty({ type: String, nullable: true })
  departmentName!: string | null;
  @ApiProperty({ type: String })
  roleId!: string;
  @ApiProperty({ type: String })
  roleCode!: string;
  @ApiProperty({ type: String })
  roleName!: string;
  @ApiProperty({ type: Boolean })
  isSuperAdmin!: boolean;
  @ApiProperty({ type: [PermissionGrantDto] })
  permissions!: readonly PermissionGrantDto[];
}

export class SessionPayloadDto {
  @ApiProperty({ type: String })
  authContext!: string;
  @ApiProperty({ type: Number })
  expiresAt!: number;
  @ApiProperty({ type: Boolean })
  mustChangePassword!: boolean;
  @ApiProperty({ type: SessionUserDto })
  user!: SessionUserDto;
}

export class SessionEnvelopeDto {
  @ApiProperty({ type: SessionPayloadDto })
  data!: SessionPayloadDto;
}

export class NullableSessionEnvelopeDto {
  @ApiProperty({
    oneOf: [
      { $ref: getSchemaPath(SessionPayloadDto) },
      { type: 'string', nullable: true, enum: [null] },
    ],
  })
  data!: SessionPayloadDto | null;
}

export class LoginRequestDto {
  @ApiPropertyOptional({ type: String, pattern: '^\\d{6}$' })
  otpCode?: string;
  @ApiProperty({ type: String })
  username!: string;
  @ApiProperty({ type: String })
  password!: string;
  @ApiPropertyOptional({ type: Boolean })
  remember?: boolean;
}

export class LogoutResultDto {
  @ApiProperty({ type: Boolean, enum: [true] })
  revoked!: true;
}

export class LogoutEnvelopeDto {
  @ApiProperty({ type: LogoutResultDto })
  data!: LogoutResultDto;
}

export class VerifyPasswordDto {
  @ApiProperty({ type: String, minLength: 1, writeOnly: true })
  password!: string;
}
export class VerifiedPasswordDto {
  @ApiProperty({ type: Boolean, enum: [true] })
  verified!: true;
}

export class ChangePasswordDto {
  @ApiProperty({ type: String })
  currentPassword!: string;
  @ApiProperty({ type: String })
  newPassword!: string;
}

export class UpdateProfileDto {
  @ApiProperty({ type: String })
  displayName!: string;
  @ApiPropertyOptional({ type: String, nullable: true })
  email?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true })
  avatarUrl?: string | null;
}

export class FactorStatusDto {
  @ApiProperty({ type: Boolean }) enabled!: boolean;
  @ApiProperty({ type: Boolean }) hasRecoveryCode!: boolean;
  @ApiProperty({ type: Boolean }) canEnroll!: boolean;
}
export class FactorResultDto {
  @ApiProperty({ type: Boolean }) enabled!: boolean;
  @ApiProperty({ type: Boolean }) hasRecoveryCode!: boolean;
  @ApiPropertyOptional({ type: String }) recoveryCode?: string;
}
export class RecoveryCodeRequestDto {
  @ApiProperty({ type: String }) password!: string;
  @ApiPropertyOptional({ type: String }) otpCode?: string;
}
export class AuthenticatorChangeDto {
  @ApiProperty({ type: String }) password!: string;
  @ApiProperty({ type: String }) otpCode!: string;
  @ApiProperty({ enum: ['enable', 'disable'] }) action!: 'enable' | 'disable';
  @ApiPropertyOptional({ type: String }) secret?: string;
}
export class RecoverAccountDto {
  @ApiProperty({ type: String }) username!: string;
  @ApiProperty({ type: String }) recoveryCode!: string;
  @ApiProperty({ type: String }) newPassword!: string;
}

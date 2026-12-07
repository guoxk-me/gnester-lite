import {
  ApiProperty,
  ApiPropertyOptional,
  getSchemaPath,
} from '@nestjs/swagger';

// AI modified: explicit wire models preserve the existing controller validation and serialization.
export class GenericErrorResponseDto {
  @ApiProperty({ type: Number })
  statusCode!: number;
  @ApiProperty({ type: String })
  requestId!: string;
}

export class AppErrorResponseDto extends GenericErrorResponseDto {
  @ApiProperty({ type: String })
  code!: string;
  @ApiProperty({ type: String })
  message!: string;
  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: { type: 'string' },
  })
  fieldErrors?: Record<string, string>;
}

export class PermissionGrantDto {
  @ApiProperty({ type: String })
  action!: string;
  @ApiProperty({ type: String })
  subject!: string;
}

export class SessionUserDto {
  // AI modified: clients receive the role scope and its department selection in the session.
  @ApiProperty({ enum: ['all', 'dept_and_sub', 'dept', 'self', 'custom'] })
  dataScope!: string;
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

export class HealthyProbeDto {
  @ApiProperty({ type: String, enum: ['ok'] })
  status!: 'ok';
}

export class UnavailableProbeDto {
  @ApiProperty({ type: String, enum: ['unavailable'] })
  status!: 'unavailable';
}

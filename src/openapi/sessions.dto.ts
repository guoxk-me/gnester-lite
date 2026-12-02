import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

// AI modified: describe the HTTP payload independently of persistence and controller validation.
export class OwnSessionDto {
  @ApiProperty({ type: String })
  id!: string;
  @ApiProperty({ type: Boolean })
  remember!: boolean;
  @ApiProperty({ type: Boolean })
  current!: boolean;
  @ApiProperty({ type: String })
  userAgent!: string;
  @ApiProperty({ type: String })
  ipAddress!: string;
  @ApiProperty({ type: String, format: 'date-time' })
  lastActiveAt!: string;
  @ApiProperty({ type: String, format: 'date-time' })
  idleExpiresAt!: string;
  @ApiProperty({ type: String, format: 'date-time' })
  absoluteExpiresAt!: string;
  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: string;
}

export class AdminSessionDto extends OwnSessionDto {
  @ApiProperty({ type: String })
  userId!: string;
  @ApiProperty({ type: String })
  username!: string;
  @ApiProperty({ type: String })
  displayName!: string;
  @ApiProperty({ type: String })
  roleName!: string;
  @ApiProperty({ type: Boolean })
  isSuperAdmin!: boolean;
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

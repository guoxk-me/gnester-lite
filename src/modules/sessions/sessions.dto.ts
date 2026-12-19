import { ApiProperty } from '@nestjs/swagger';
import type { SessionSummary } from './sessions.types.js';

export class OwnSessionDto implements SessionSummary {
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

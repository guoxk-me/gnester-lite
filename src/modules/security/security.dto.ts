import { ApiProperty } from '@nestjs/swagger';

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

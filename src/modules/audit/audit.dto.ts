import { ApiProperty } from '@nestjs/swagger';
import type { AuditLogRecord } from './audit.types.js';

export class AuditLogDto implements AuditLogRecord {
  @ApiProperty({ type: String })
  id!: string;
  @ApiProperty({ type: String, nullable: true })
  actorUserId!: string | null;
  @ApiProperty({ type: String })
  actorUsername!: string;
  @ApiProperty({ type: String })
  actorDisplayName!: string;
  @ApiProperty({ type: String })
  action!: AuditLogRecord['action'];
  @ApiProperty({ type: String })
  targetType!: string;
  @ApiProperty({ type: String, nullable: true })
  targetId!: string | null;
  @ApiProperty({ type: String })
  targetLabel!: string;
  @ApiProperty({ enum: ['success', 'failure'] })
  status!: AuditLogRecord['status'];
  @ApiProperty({ type: String })
  ipAddress!: string;
  @ApiProperty({ type: String })
  userAgent!: string;
  @ApiProperty({ type: 'object', additionalProperties: true })
  detail!: Record<string, unknown>;
  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: string;
}

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
class RetentionDto {
  @ApiProperty({ type: Number }) retentionDays!: number;
}
class CleanupResultDto {
  @ApiProperty({ type: Number }) removed!: number;
}
export class ScheduledJobDto {
  @ApiProperty({ type: String }) id!: string;
  @ApiProperty({ type: String }) code!: string;
  @ApiProperty({ type: String }) name!: string;
  @ApiProperty({ type: String }) description!: string;
  @ApiProperty({ type: String }) cronExpression!: string;
  @ApiProperty({ type: Boolean }) enabled!: boolean;
  @ApiProperty({ type: RetentionDto }) payload!: RetentionDto;
  @ApiProperty({ type: Number }) timeoutMs!: number;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' })
  nextRunAt!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' })
  lastRunAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) lastStatus!: string | null;
  @ApiProperty({ type: Number, nullable: true }) lastDurationMs!: number | null;
  @ApiProperty({ type: String, nullable: true }) lastSummary!: string | null;
  @ApiProperty({ type: String, format: 'date-time' }) createdAt!: string;
  @ApiProperty({ type: String, format: 'date-time' }) updatedAt!: string;
}
export class ScheduledJobRunDto {
  @ApiProperty({ type: String }) id!: string;
  @ApiProperty({ type: String }) jobId!: string;
  @ApiProperty({ type: String }) jobCode!: string;
  @ApiProperty({ type: String }) triggerType!: string;
  @ApiProperty({ type: String, nullable: true }) triggeredByUserId!:
    | string
    | null;
  @ApiProperty({ type: String, nullable: true }) triggeredByUsername!:
    | string
    | null;
  @ApiProperty({ type: String }) status!: string;
  @ApiProperty({ type: String, format: 'date-time' }) startedAt!: string;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' })
  finishedAt!: string | null;
  @ApiProperty({ type: Number, nullable: true }) durationMs!: number | null;
  @ApiProperty({ type: CleanupResultDto, nullable: true })
  resultJson!: CleanupResultDto | null;
  @ApiProperty({ type: String, nullable: true }) errorMessage!: string | null;
  @ApiProperty({ type: String, format: 'date-time' }) createdAt!: string;
}
export class UpdateJobDto {
  @ApiPropertyOptional({ type: Boolean }) enabled?: boolean;
  @ApiPropertyOptional({ type: String }) cronExpression?: string;
  @ApiPropertyOptional({ type: RetentionDto }) payload?: RetentionDto;
  @ApiPropertyOptional({ type: Number, minimum: 1000, maximum: 300000 })
  timeoutMs?: number;
  @ApiPropertyOptional({ type: String, maxLength: 500 }) description?: string;
}

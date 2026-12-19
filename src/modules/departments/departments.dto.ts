import {
  ApiProperty,
  ApiPropertyOptional,
  ApiExtraModels,
  getSchemaPath,
} from '@nestjs/swagger';
import type {
  DepartmentRecord,
  DepartmentLeaderSummary,
  DepartmentTreeNode,
} from './departments.types.js';

// AI modified: describe the HTTP payload independently of persistence and controller validation.
export class DepartmentLeaderDto implements DepartmentLeaderSummary {
  @ApiProperty({ type: String })
  id!: string;
  @ApiProperty({ type: String })
  username!: string;
  @ApiProperty({ type: String })
  displayName!: string;
  @ApiProperty({ type: String, nullable: true })
  avatarUrl!: string | null;
}

export class DepartmentDto implements DepartmentRecord {
  @ApiProperty({ type: String })
  id!: string;
  @ApiProperty({ type: String, nullable: true })
  parentId!: string | null;
  @ApiProperty({ type: String })
  code!: string;
  @ApiProperty({ type: String })
  name!: string;
  @ApiProperty({ type: String, nullable: true })
  leaderUserId!: string | null;
  @ApiProperty({ type: String })
  leaderName!: string;
  @ApiProperty({ type: Number })
  sortOrder!: number;
  @ApiProperty({ type: Boolean })
  enabled!: boolean;
  @ApiProperty({ type: String })
  description!: string;
  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: string;
  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt!: string;
}

// AI modified: tree and edit responses always contain a leader (possibly null); reorder returns the bare record.
@ApiExtraModels(DepartmentLeaderDto)
export class DepartmentWithLeaderDto extends DepartmentDto {
  @ApiProperty({
    oneOf: [
      { $ref: getSchemaPath(DepartmentLeaderDto) },
      { type: 'object', nullable: true, enum: [null] },
    ],
  })
  leader!: DepartmentLeaderDto | null;
}
export class DepartmentTreeDto
  extends DepartmentWithLeaderDto
  implements DepartmentTreeNode
{
  @ApiProperty({ type: Number })
  userCount!: number;
  @ApiProperty({ type: Number })
  totalUserCount!: number;
  @ApiProperty({ type: () => [DepartmentTreeDto] })
  children!: DepartmentTreeDto[];
}

export class UpdateDepartmentDto {
  @ApiPropertyOptional({ type: String, nullable: true })
  parentId?: string | null;
  @ApiProperty({ type: String, minLength: 1, maxLength: 64 })
  name!: string;
  @ApiPropertyOptional({ type: String, nullable: true })
  leaderUserId?: string | null;
  @ApiPropertyOptional({ type: String })
  leaderName?: string;
  @ApiPropertyOptional({ type: Number })
  sortOrder?: number;
  @ApiPropertyOptional({ type: Boolean })
  enabled?: boolean;
  @ApiPropertyOptional({ type: String })
  description?: string;
}

export class CreateDepartmentDto extends UpdateDepartmentDto {
  @ApiProperty({ type: String, pattern: '^[a-z][a-z0-9_-]{1,63}$' })
  code!: string;
}

export class ReorderDepartmentDto {
  @ApiProperty({ enum: ['up', 'down'] })
  direction!: 'up' | 'down';
}

export class TransferMembersDto {
  @ApiProperty({
    type: [String],
    minItems: 1,
    description: 'Select 1 to 100 distinct users.',
  })
  userIds!: string[];
  @ApiPropertyOptional({ type: String, nullable: true, default: null })
  targetDepartmentId?: string | null;
}

export class TransferredMembersDto {
  @ApiProperty({ type: Number })
  updatedCount!: number;
  @ApiProperty({ type: String, nullable: true })
  targetDepartmentId!: string | null;
  @ApiProperty({ type: String, nullable: true })
  targetDepartmentName!: string | null;
}

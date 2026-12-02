import {
  ApiExtraModels,
  ApiProperty,
  ApiPropertyOptional,
  getSchemaPath,
} from '@nestjs/swagger';
import { PermissionGrantDto } from './openapi.dto.js';

// AI modified: describe the HTTP payload independently of persistence and controller validation.
export class PermissionCatalogEntryDto extends PermissionGrantDto {
  @ApiProperty({ type: String })
  key!: string;
  @ApiProperty({ type: String })
  label!: string;
  @ApiProperty({ type: String })
  group!: string;
}

export class RoleDto {
  @ApiProperty({ type: String })
  id!: string;
  @ApiProperty({ type: String })
  code!: string;
  @ApiProperty({ type: String })
  name!: string;
  @ApiProperty({ type: String })
  description!: string;
  @ApiProperty({ type: Boolean })
  isSystem!: boolean;
  @ApiProperty({ type: () => [PermissionGrantDto] })
  permissions!: PermissionGrantDto[];
  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: string;
  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt!: string;
  @ApiProperty({ enum: ['all', 'dept_and_sub', 'dept', 'self', 'custom'] })
  dataScope!: 'all' | 'dept_and_sub' | 'dept' | 'self' | 'custom';
  @ApiProperty({ type: [String] })
  customDeptIds!: string[];
}

@ApiExtraModels(PermissionGrantDto)
export class UpdateRoleDto {
  @ApiProperty({ type: String })
  name!: string;
  @ApiPropertyOptional({ type: String })
  description?: string;
  @ApiPropertyOptional({
    type: 'array',
    items: {
      oneOf: [{ type: 'string' }, { $ref: getSchemaPath(PermissionGrantDto) }],
    },
  })
  permissions?: (string | PermissionGrantDto)[];
  @ApiPropertyOptional({
    enum: ['all', 'dept_and_sub', 'dept', 'self', 'custom'],
  })
  dataScope?: 'all' | 'dept_and_sub' | 'dept' | 'self' | 'custom';
  @ApiPropertyOptional({ type: [String] })
  customDeptIds?: string[];
}

export class CreateRoleDto extends UpdateRoleDto {
  @ApiProperty({ type: String })
  code!: string;
}

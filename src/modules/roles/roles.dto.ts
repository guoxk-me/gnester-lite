import {
  ApiExtraModels,
  ApiProperty,
  ApiPropertyOptional,
  getSchemaPath,
} from '@nestjs/swagger';
import { PermissionGrantDto } from '../access/access.dto.js';
import {
  DATA_SCOPES,
  type DataScope,
  type RoleRecord,
  type PermissionCatalogItem,
} from '../access/access.types.js';

// AI modified: describe the HTTP payload independently of persistence and controller validation.
export class PermissionCatalogEntryDto
  extends PermissionGrantDto
  implements PermissionCatalogItem
{
  @ApiProperty({ type: String })
  key!: string;
  @ApiProperty({ type: String })
  label!: string;
  @ApiProperty({ type: String })
  group!: string;
}

export class RoleDto implements RoleRecord {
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
  @ApiProperty({ enum: DATA_SCOPES })
  dataScope!: DataScope;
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
    enum: DATA_SCOPES,
  })
  dataScope?: DataScope;
  @ApiPropertyOptional({ type: [String] })
  customDeptIds?: string[];
}

export class CreateRoleDto extends UpdateRoleDto {
  @ApiProperty({ type: String })
  code!: string;
}

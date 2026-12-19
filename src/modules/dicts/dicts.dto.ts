import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  DICT_COLORS,
  type DictColor,
  type DictTypeRecord,
  type DictItemRecord,
  type DictOptionItem,
} from './dicts.types.js';

// AI modified: describe the HTTP payload independently of persistence and controller validation.
export class DictTypeDto implements DictTypeRecord {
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
  @ApiProperty({ type: Boolean })
  enabled!: boolean;
  @ApiProperty({ type: Number })
  itemCount!: number;
  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: string;
  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt!: string;
}

export class UpdateDictTypeDto {
  @ApiProperty({ type: String })
  name!: string;
  @ApiPropertyOptional({ type: String })
  description?: string;
  @ApiPropertyOptional({ type: Boolean })
  enabled?: boolean;
}

export class CreateDictTypeDto extends UpdateDictTypeDto {
  @ApiProperty({ type: String })
  code!: string;
}

export class DictOptionDto implements DictOptionItem {
  @ApiProperty({ type: String })
  label!: string;
  @ApiProperty({ type: String })
  value!: string;
  @ApiProperty({
    enum: DICT_COLORS,
  })
  color!: DictColor;
  @ApiProperty({ type: Number })
  sortOrder!: number;
  @ApiProperty({ type: String })
  description!: string;
}

export class DictItemDto extends DictOptionDto implements DictItemRecord {
  @ApiProperty({ type: String })
  id!: string;
  @ApiProperty({ type: String })
  dictTypeId!: string;
  @ApiProperty({ type: Boolean })
  enabled!: boolean;
  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: string;
  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt!: string;
}

export class WriteDictItemDto {
  @ApiProperty({ type: String })
  label!: string;
  @ApiProperty({ type: String })
  value!: string;
  @ApiPropertyOptional({
    enum: DICT_COLORS,
  })
  color?: DictColor;
  @ApiPropertyOptional({ type: Number })
  sortOrder?: number;
  @ApiPropertyOptional({ type: String })
  description?: string;
  @ApiPropertyOptional({ type: Boolean })
  enabled?: boolean;
}

export class DictImportRowDto {
  @ApiPropertyOptional({ type: Number })
  rowNumber?: number;
  @ApiProperty({ type: String })
  label!: string;
  @ApiProperty({ type: String })
  value!: string;
  @ApiPropertyOptional({ type: Number })
  sortOrder?: number;
  @ApiPropertyOptional({ type: String })
  remark?: string;
  @ApiPropertyOptional({ type: Boolean })
  enabled?: boolean;
}

export class ImportDictItemsDto {
  @ApiProperty({ type: () => [DictImportRowDto], minItems: 1, maxItems: 500 })
  rows!: DictImportRowDto[];
}

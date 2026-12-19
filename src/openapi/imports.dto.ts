import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class ImportErrorDto {
  @ApiProperty({ type: Number })
  rowNumber!: number;
  @ApiPropertyOptional({ type: String })
  field?: string;
  @ApiProperty({ type: String })
  message!: string;
}

export class BatchImportReportDto {
  @ApiProperty({ type: Number })
  total!: number;
  @ApiProperty({ type: Number })
  created!: number;
  @ApiProperty({ type: Number })
  failed!: number;
  @ApiProperty({ type: () => [ImportErrorDto] })
  errors!: ImportErrorDto[];
}

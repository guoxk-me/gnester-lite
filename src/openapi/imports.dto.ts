import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

// AI modified: describe the HTTP payload independently of persistence and controller validation.
export class ImportErrorDto {
  @ApiProperty({ type: Number })
  rowNumber!: number;
  @ApiPropertyOptional({ type: String })
  field?: string;
  @ApiProperty({ type: String })
  message!: string;
}

export class IssuedCredentialDto {
  @ApiProperty({ type: String })
  username!: string;
  @ApiProperty({ type: String })
  temporaryPassword!: string;
  @ApiProperty({ type: String, format: 'date-time' })
  tempPasswordExpiresAt!: string;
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

// AI modified: only newly created users receive one-time credentials in their import response.
export class UserImportReportDto extends BatchImportReportDto {
  @ApiPropertyOptional({ type: () => [IssuedCredentialDto] })
  credentials?: IssuedCredentialDto[];
}

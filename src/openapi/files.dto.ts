import { ApiProperty } from '@nestjs/swagger';

// AI modified: describe the HTTP payload independently of persistence and controller validation.
export class StoredFileDto {
  @ApiProperty({ type: Number, required: false }) referenceCount?: number;
  @ApiProperty({ type: String })
  id!: string;
  @ApiProperty({ type: String })
  storageDriver!: string;
  @ApiProperty({ type: String })
  originalName!: string;
  @ApiProperty({ type: String })
  mimeType!: string;
  @ApiProperty({ type: Number })
  sizeBytes!: number;
  @ApiProperty({ type: String })
  sha256!: string;
  @ApiProperty({ type: String })
  category!: string;
  @ApiProperty({ type: String, nullable: true })
  uploaderId!: string | null;
  @ApiProperty({ type: String })
  uploaderName!: string;
  @ApiProperty({ type: String })
  url!: string;
  @ApiProperty({ type: String })
  downloadUrl!: string;
  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: string;
}

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { ProjectEntity } from './projects.entity.js';

export class CreateProjectDto {
  @ApiProperty({ type: String, minLength: 1, maxLength: 120 })
  title!: string;

  @ApiPropertyOptional({ type: Boolean, default: true })
  enabled?: boolean;
}

export class UpdateProjectDto {
  @ApiPropertyOptional({ type: String, minLength: 1, maxLength: 120 })
  title?: string;

  @ApiPropertyOptional({ type: Boolean })
  enabled?: boolean;
}

export class ProjectDto implements ProjectEntity {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ type: String })
  title!: string;

  @ApiProperty({ type: Boolean })
  enabled!: boolean;
}

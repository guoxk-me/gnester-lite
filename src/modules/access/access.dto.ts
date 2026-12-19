import { ApiProperty } from '@nestjs/swagger';
import type { PermissionGrant } from './access.types.js';

export class PermissionGrantDto implements PermissionGrant {
  @ApiProperty({ type: String })
  action!: string;
  @ApiProperty({ type: String })
  subject!: string;
}

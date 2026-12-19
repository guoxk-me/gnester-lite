import { ApiProperty } from '@nestjs/swagger';

export class HealthyProbeDto {
  @ApiProperty({ type: String, enum: ['ok'] })
  status!: 'ok';
}

export class UnavailableProbeDto {
  @ApiProperty({ type: String, enum: ['unavailable'] })
  status!: 'unavailable';
}

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class GenericErrorResponseDto {
  @ApiProperty({ type: Number })
  statusCode!: number;
  @ApiProperty({ type: String })
  requestId!: string;
}

export class AppErrorResponseDto extends GenericErrorResponseDto {
  @ApiProperty({ type: String })
  code!: string;
  @ApiProperty({ type: String })
  message!: string;
  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: { type: 'string' },
  })
  fieldErrors?: Record<string, string>;
}

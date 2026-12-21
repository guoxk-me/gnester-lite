import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
export class TitleDto {
  @ApiProperty({ type: String, maxLength: 128 }) title!: string;
}
export class ConversationDto extends TitleDto {
  @ApiProperty({ type: String, format: 'uuid' }) id!: string;
  @ApiProperty({ type: String, format: 'date-time' }) updatedAt!: string;
}
export class RunDto extends TitleDto {
  @ApiProperty({ type: String, format: 'uuid' }) id!: string;
  @ApiProperty({ type: String }) conversationId!: string;
  @ApiProperty({ type: String }) goal!: string;
  @ApiProperty({ type: String }) summary!: string;
  @ApiProperty({ type: [String] }) tags!: string[];
  @ApiProperty({ type: String }) mode!: string;
  @ApiProperty({ type: String }) status!: string;
  @ApiProperty({ type: String, format: 'date-time' }) startedAt!: string;
  @ApiPropertyOptional({ type: [Object] }) steps?: object[];
  @ApiPropertyOptional({ type: [String] }) tools?: string[];
}
export class ConversationDetailDto extends ConversationDto {
  @ApiProperty({ type: [Object] }) messages!: object[];
  @ApiProperty({ type: [RunDto] }) runs!: RunDto[];
}
export class TurnDto {
  @ApiProperty({ type: String, format: 'uuid' }) runId!: string;
  @ApiProperty({ enum: ['read', 'execute'] }) mode!: string;
  @ApiProperty({ type: Object, description: 'user, resume or tool-results' })
  input!: object;
  @ApiProperty({ type: [Object], maxItems: 64 }) tools!: object[];
  @ApiPropertyOptional({ type: Object }) page?: object;
  @ApiPropertyOptional({ type: String }) language?: string;
}
export class CheckpointDto {
  @ApiProperty({ enum: ['steps', 'cancel'] }) kind!: string;
  @ApiPropertyOptional({ type: [Object] }) steps?: object[];
}

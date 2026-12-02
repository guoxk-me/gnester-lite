import { ApiProperty } from '@nestjs/swagger';

class RuntimeMetricsDto {
  @ApiProperty({ type: String })
  nodeVersion!: string;
  @ApiProperty({ type: String })
  platform!: string;
  @ApiProperty({ type: String })
  arch!: string;
  @ApiProperty({ type: Number })
  pid!: number;
  @ApiProperty({ type: Number })
  uptimeSeconds!: number;
}

class MemoryMetricsDto {
  @ApiProperty({ type: Number })
  rssBytes!: number;
  @ApiProperty({ type: Number })
  heapUsedBytes!: number;
  @ApiProperty({ type: Number })
  heapTotalBytes!: number;
  @ApiProperty({ type: Number })
  systemTotalBytes!: number;
  @ApiProperty({ type: Number })
  systemFreeBytes!: number;
}

class CpuMetricsDto {
  @ApiProperty({ type: Number })
  cores!: number;
  @ApiProperty({ type: [Number], minItems: 3, maxItems: 3 })
  loadAverage!: number[];
}

class TableCountsDto {
  @ApiProperty({ type: Number })
  users!: number;
  @ApiProperty({ type: Number })
  roles!: number;
  @ApiProperty({ type: Number })
  activeSessions!: number;
  @ApiProperty({ type: Number })
  auditLogs!: number;
  @ApiProperty({ type: Number })
  storedFiles!: number;
  @ApiProperty({ type: Number })
  departments!: number;
}

class DatabaseMetricsDto {
  @ApiProperty({ enum: ['up'] })
  status!: 'up';
  @ApiProperty({ type: Number })
  latencyMs!: number;
  @ApiProperty({ type: String })
  version!: string;
  @ApiProperty({ type: Number })
  databaseSizeBytes!: number;
  @ApiProperty({ type: Number })
  activeConnections!: number;
  @ApiProperty({ type: () => TableCountsDto })
  tables!: TableCountsDto;
}

class StorageMetricsDto {
  @ApiProperty({ enum: ['local', 's3'] })
  driver!: 'local' | 's3';
  @ApiProperty({ type: Number })
  maxFileSizeMb!: number;
}

export class SystemMonitorDto {
  @ApiProperty({ type: String, format: 'date-time' })
  capturedAt!: string;
  @ApiProperty({ type: () => RuntimeMetricsDto })
  runtime!: RuntimeMetricsDto;
  @ApiProperty({ type: () => MemoryMetricsDto })
  memory!: MemoryMetricsDto;
  @ApiProperty({ type: () => CpuMetricsDto })
  cpu!: CpuMetricsDto;
  @ApiProperty({ type: () => DatabaseMetricsDto })
  database!: DatabaseMetricsDto;
  @ApiProperty({ type: () => StorageMetricsDto })
  storage!: StorageMetricsDto;
}

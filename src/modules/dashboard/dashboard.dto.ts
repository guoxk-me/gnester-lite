import { ApiProperty } from '@nestjs/swagger';

export class ActivityDayDto {
  @ApiProperty({ type: String, format: 'date' })
  date!: string;
  @ApiProperty({ type: Number })
  logins!: number;
  @ApiProperty({ type: Number })
  operations!: number;
}

export class DistributionDto {
  @ApiProperty({ type: String })
  category!: string;
  @ApiProperty({ type: Number })
  count!: number;
}

export class RoleDistributionDto {
  @ApiProperty({ type: String })
  roleCode!: string;
  @ApiProperty({ type: String })
  roleName!: string;
  @ApiProperty({ type: Number })
  count!: number;
}

export class DashboardDto {
  @ApiProperty({ enum: ['global', 'personal'] })
  scope!: 'global' | 'personal';
  @ApiProperty({ type: () => [ActivityDayDto] })
  activityTrend!: ActivityDayDto[];
  @ApiProperty({ type: () => [RoleDistributionDto] })
  roleDistribution!: RoleDistributionDto[];
  @ApiProperty({ type: () => [DistributionDto] })
  actionBreakdown!: DistributionDto[];
  @ApiProperty({ type: () => [DistributionDto] })
  deviceDistribution!: DistributionDto[];
}

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { UserRecord } from './users.types.js';
import { BatchImportReportDto } from '../../openapi/imports.dto.js';

// AI modified: describe the HTTP payload independently of persistence and controller validation.
export class AdminUserDto implements UserRecord {
  @ApiProperty({ type: String })
  id!: string;
  @ApiProperty({ type: String })
  username!: string;
  @ApiProperty({ type: String })
  displayName!: string;
  @ApiProperty({ type: String, nullable: true })
  email!: string | null;
  @ApiProperty({ type: String, nullable: true })
  avatarUrl!: string | null;
  @ApiProperty({ type: String })
  roleId!: string;
  @ApiProperty({ type: String, nullable: true })
  departmentId!: string | null;
  @ApiProperty({ type: Boolean })
  enabled!: boolean;
  @ApiProperty({ type: Boolean })
  mustChangePassword!: boolean;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  tempPasswordExpiresAt!: string | null;
  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: string;
  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt!: string;
  @ApiProperty({ type: String })
  roleCode!: string;
  @ApiProperty({ type: String })
  roleName!: string;
  @ApiProperty({ type: Boolean })
  isSuperAdmin!: boolean;
  @ApiProperty({ type: String, nullable: true })
  departmentName!: string | null;
}

export class UpdateUserDto {
  @ApiProperty({ type: String })
  displayName!: string;
  @ApiProperty({ type: String })
  roleId!: string;
  @ApiPropertyOptional({ type: String, nullable: true })
  email?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true })
  departmentId?: string | null;
  @ApiPropertyOptional({ type: Boolean })
  enabled?: boolean;
}

export class CreateUserDto extends UpdateUserDto {
  @ApiProperty({ type: String })
  username!: string;
}

export class CreatedUserDto {
  @ApiProperty({ type: () => AdminUserDto })
  user!: AdminUserDto;
  @ApiProperty({ type: String })
  temporaryPassword!: string;
}

export class PasswordResetDto {
  @ApiProperty({ type: String })
  userId!: string;
  @ApiProperty({ type: String })
  temporaryPassword!: string;
  @ApiProperty({ type: String, format: 'date-time' })
  tempPasswordExpiresAt!: string;
}

export class UserImportRowDto {
  @ApiPropertyOptional({ type: Number })
  rowNumber?: number;
  @ApiProperty({ type: String })
  username!: string;
  @ApiProperty({ type: String })
  displayName!: string;
  @ApiPropertyOptional({ type: String })
  email?: string;
  @ApiProperty({ type: String })
  roleCode!: string;
  @ApiPropertyOptional({ type: String })
  departmentCode?: string;
  @ApiPropertyOptional({ type: Boolean })
  enabled?: boolean;
}

export class ImportUsersDto {
  @ApiProperty({ type: () => [UserImportRowDto], minItems: 1, maxItems: 500 })
  rows!: UserImportRowDto[];
}

export class IssuedCredentialDto {
  @ApiProperty({ type: String })
  username!: string;
  @ApiProperty({ type: String })
  temporaryPassword!: string;
  @ApiProperty({ type: String, format: 'date-time' })
  tempPasswordExpiresAt!: string;
}

// AI modified: only newly created users receive one-time credentials in their import response.
export class UserImportReportDto extends BatchImportReportDto {
  @ApiPropertyOptional({ type: () => [IssuedCredentialDto] })
  credentials?: IssuedCredentialDto[];
}

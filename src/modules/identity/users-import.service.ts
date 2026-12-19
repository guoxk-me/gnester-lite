import { Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppError } from '../../common/app-error.js';
import { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedPrincipal } from './identity.types.js';
import { importRows, importText, importEnabled } from './batch-import.js';
import { ERROR_CODES } from '../../common/error-codes.js';
import { AccessService } from '../access/access.service.js';
import { DepartmentsService } from '../departments/departments.service.js';
import { UsersAdminService } from './users-admin.service.js';

@Injectable()
export class UsersImportService {
  constructor(
    @Inject(UsersAdminService) private readonly users: UsersAdminService,
    @Inject(AccessService) private readonly access: AccessService,
    @Inject(DepartmentsService)
    private readonly departments: DepartmentsService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(DataSource) private readonly dataSource: DataSource,
  ) {}

  async importUsers(body: unknown, actor: AuthenticatedPrincipal) {
    // AI modified: valid rows and their audit summary commit together; row conflicts use savepoints.
    return this.dataSource.transaction(async (manager) => {
      const report = await importRows(body, 'username', async (row) => {
        const username = importText(row, 'username', 64);
        const displayName = importText(row, 'displayName', 64);
        const roleCode = importText(row, 'roleCode', 64);
        const departmentCode = importText(row, 'departmentCode', 64, false);
        const email = importText(row, 'email', 254, false);
        if (
          !/^[\p{L}\p{N}_.@-]+$/u.test(username) ||
          (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
        )
          throw AppError.validation('用户名或邮箱格式无效');
        const roleId = await this.access.idForCode(roleCode, manager);
        const departmentId = departmentCode
          ? await this.departments.idForCode(departmentCode, manager)
          : null;
        if (!roleId || (departmentCode && !departmentId))
          throw new AppError({
            status: 400,
            code: ERROR_CODES.INVALID_REFERENCE,
            message: !roleId ? '角色编码不存在' : '部门编码不存在',
          });
        const issued = await this.users.createAdminUser(
          {
            username,
            displayName,
            roleId,
            departmentId,
            email: email || null,
            enabled: importEnabled(row),
          },
          undefined,
          manager,
        );
        // AI modified: temporary passwords are returned once to the creating admin, never copied into audit records.
        return {
          username,
          temporaryPassword: issued.temporaryPassword,
          tempPasswordExpiresAt: issued.user.tempPasswordExpiresAt!,
        };
      });
      await this.audit.record(
        {
          actorUserId: actor.user.id,
          actorUsername: actor.user.username,
          action: 'users.batch_import',
          status: 'success',
          targetType: 'user',
          detail: { created: report.created, failed: report.failed },
        },
        manager,
      );
      return report;
    });
  }
}

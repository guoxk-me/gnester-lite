import { Inject, Injectable } from '@nestjs/common';
import { AccessService } from '../access/access.service.js';
import { AuditService } from '../audit/audit.service.js';
import { UsersService } from '../users/users.service.js';
import { SessionsService } from '../sessions/sessions.service.js';
import type { AuthenticatedPrincipal } from './identity.types.js';
import { DataScopeService } from './data-scope.service.js';

// AI modified: resolve dashboard counts against the same data scope.
@Injectable()
export class DashboardService {
  constructor(
    @Inject(AccessService) private readonly access: AccessService,
    @Inject(DataScopeService) private readonly dataScope: DataScopeService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(UsersService) private readonly users: UsersService,
    @Inject(SessionsService) private readonly sessions: SessionsService,
  ) {}

  // AI modified: combine module-owned reads here. Stable sorting preserves code order for ties.
  private async roleDistribution() {
    const [roles, counts] = await Promise.all([
      this.access.listRoleLabels(),
      this.users.countUsersByRole(),
    ]);
    return roles
      .map(({ id, code, name }) => ({
        roleCode: code,
        roleName: name,
        count: counts.get(id) ?? 0,
      }))
      .sort((left, right) => right.count - left.count);
  }

  async dashboardOverview(principal: AuthenticatedPrincipal, days: 7 | 30) {
    // AI modified: derive scope from the authenticated principal, including the SQL predicate.
    const global =
      this.access.hasPermission(principal.role, 'read', 'AuditLog') &&
      (await this.dataScope.resolveDataScope(principal)).mode === 'all';
    const activity = await this.audit.activityOverview(
      days,
      global ? null : principal.user.id,
    );
    const [roleDistribution, devices] = await Promise.all([
      global ? this.roleDistribution() : [],
      global
        ? []
        : this.sessions.listUserSessions(
            principal.user.id,
            principal.session.id,
          ),
    ]);
    const counts = new Map<string, number>();
    for (const session of devices) {
      const category = /mobile|android|iphone|ipad/i.test(session.userAgent)
        ? 'mobile'
        : 'desktop';
      counts.set(category, (counts.get(category) ?? 0) + 1);
    }
    return {
      scope: global ? 'global' : 'personal',
      ...activity,
      roleDistribution,
      deviceDistribution: Array.from(counts, ([category, count]) => ({
        category,
        count,
      })),
    };
  }
}

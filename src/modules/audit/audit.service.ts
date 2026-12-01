import { Inject, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager, type Repository } from 'typeorm';
import { AuditLogEntity } from './audit-log.entity.js';
import type {
  AuditLogListQuery,
  AuditLogListResult,
  AuditLogRecord,
  RecordAuditLogInput,
} from './audit.types.js';

function toAuditLogRecord(entity: AuditLogEntity): AuditLogRecord {
  return {
    id: entity.id,
    actorUserId: entity.actorUserId,
    actorUsername: entity.actorUsername,
    actorDisplayName: entity.actorDisplayName,
    action: entity.action,
    targetType: entity.targetType,
    targetId: entity.targetId,
    targetLabel: entity.targetLabel,
    status: entity.status,
    ipAddress: entity.ipAddress,
    userAgent: entity.userAgent,
    detail: entity.detail ?? {},
    createdAt: entity.createdAt.toISOString(),
  };
}

@Injectable()
export class AuditService {
  constructor(@Inject(DataSource) private readonly dataSource: DataSource) {}

  private repo(manager?: EntityManager): Repository<AuditLogEntity> {
    return (manager ?? this.dataSource.manager).getRepository(AuditLogEntity);
  }

  async record(
    input: RecordAuditLogInput,
    manager?: EntityManager,
  ): Promise<AuditLogRecord> {
    const repository = this.repo(manager);
    const entity = repository.create({
      actorUserId: input.actorUserId ?? null,
      actorUsername: input.actorUsername.slice(0, 64),
      actorDisplayName: (input.actorDisplayName ?? '').slice(0, 64),
      action: input.action,
      targetType: input.targetType.slice(0, 64),
      targetId: input.targetId ? input.targetId.slice(0, 64) : null,
      targetLabel: (input.targetLabel ?? '').slice(0, 128),
      status: input.status,
      ipAddress: (input.ipAddress ?? '').slice(0, 64),
      userAgent: (input.userAgent ?? '').slice(0, 255),
      detail: input.detail ?? {},
    });
    const saved = await repository.save(entity);
    return toAuditLogRecord(saved);
  }

  async activityOverview(days: number, actorId: string | null) {
    const today = new Date().toISOString().slice(0, 10);
    const start = new Date(today + 'T00:00:00Z');
    start.setUTCDate(start.getUTCDate() - days + 1);
    const rows = await this.dataSource.query<
      { date: string; action: string; count: number }[]
    >(
      "SELECT to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD') AS date,action,count(*)::int AS count FROM audit_logs WHERE created_at >= $1 AND created_at < $2 AND ($3::uuid IS NULL OR actor_user_id=$3) GROUP BY 1,action",
      [start, new Date(start.getTime() + days * 86400000), actorId],
    );
    const activityTrend = Array.from({ length: days }, (_, i) => ({
      date: new Date(start.getTime() + i * 86400000).toISOString().slice(0, 10),
      logins: 0,
      operations: 0,
    }));
    const categories = new Map<string, number>();
    for (const row of rows) {
      const day = activityTrend.find((d) => d.date === row.date);
      if (!day) continue;
      if (row.action === 'auth.login') day.logins += row.count;
      else day.operations += row.count;
      categories.set(row.action, (categories.get(row.action) ?? 0) + row.count);
    }
    return {
      activityTrend,
      actionBreakdown: [...categories]
        .map(([category, count]) => ({ category, count }))
        .sort(
          (a, b) => b.count - a.count || a.category.localeCompare(b.category),
        )
        .slice(0, 8),
    };
  }
  async recentFailedLogins(userId: string, now: Date): Promise<number> {
    const rows = await this.dataSource.query<{ count: number }[]>(
      "SELECT count(*)::int AS count FROM audit_logs WHERE actor_user_id=$1 AND action='auth.login' AND status='failure' AND detail->>'reason'='INVALID_CREDENTIALS' AND created_at > GREATEST($2::timestamptz,COALESCE((SELECT max(created_at) FROM audit_logs WHERE actor_user_id=$1 AND action='auth.login' AND status='success'),'-infinity'))",
      [userId, new Date(now.getTime() - 15 * 60_000)],
    );
    return rows[0]?.count ?? 0;
  }
  async listLogs(
    query: AuditLogListQuery,
    manager?: EntityManager,
  ): Promise<AuditLogListResult> {
    const qb = this.repo(manager).createQueryBuilder('log');
    if (query.actorUserId?.trim()) {
      qb.andWhere('log.actorUserId = :actorUserId', {
        actorUserId: query.actorUserId.trim(),
      });
    }
    if (query.keyword?.trim()) {
      const pattern = `%${query.keyword.trim().toLowerCase()}%`;
      qb.andWhere(
        '(LOWER(log.actorUsername) LIKE :pattern OR LOWER(log.actorDisplayName) LIKE :pattern OR LOWER(log.targetLabel) LIKE :pattern OR LOWER(log.ipAddress) LIKE :pattern)',
        { pattern },
      );
    }
    if (query.action?.trim()) {
      qb.andWhere('log.action = :action', { action: query.action.trim() });
    }
    if (query.status === 'success' || query.status === 'failure') {
      qb.andWhere('log.status = :status', { status: query.status });
    }
    if (query.dateFrom) {
      const start = new Date(query.dateFrom);
      if (!Number.isNaN(start.getTime())) {
        qb.andWhere('log.createdAt >= :dateFrom', { dateFrom: start });
      }
    }
    if (query.dateTo) {
      const end = new Date(query.dateTo);
      if (!Number.isNaN(end.getTime())) {
        qb.andWhere('log.createdAt <= :dateTo', { dateTo: end });
      }
    }
    qb.orderBy('log.createdAt', 'DESC')
      .skip((query.page - 1) * query.pageSize)
      .take(query.pageSize);
    const [entities, total] = await qb.getManyAndCount();
    return {
      records: entities.map(toAuditLogRecord),
      total,
    };
  }
}

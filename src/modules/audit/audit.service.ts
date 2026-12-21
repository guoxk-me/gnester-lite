import { aiAudit } from '../../common/ai-audit.js';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';
import { escapeLikePattern } from '../../common/request-parsers.js';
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
  constructor(
    @InjectRepository(AuditLogEntity)
    private readonly auditLogs: Repository<AuditLogEntity>,
    @InjectPinoLogger(AuditService.name) private readonly logger: PinoLogger,
  ) {}

  async monitorLogCount(manager: EntityManager): Promise<number> {
    // AI modified: PostgreSQL statistics avoid a full audit-table scan on large installations.
    const [row] = await manager.query<{ count: number }[]>(
      `SELECT CASE WHEN reltuples >= 10000 THEN round(reltuples::double precision)
               ELSE (SELECT count(*) FROM audit_logs)::double precision END AS count
         FROM pg_class WHERE oid = 'audit_logs'::regclass`,
    );
    return row!.count;
  }

  // AI modified: join the business transaction when supplied, including its rollback.
  private repo(manager?: EntityManager): Repository<AuditLogEntity> {
    return manager?.getRepository(AuditLogEntity) ?? this.auditLogs;
  }

  async recordBestEffort(input: RecordAuditLogInput): Promise<void> {
    try {
      await this.record(input);
    } catch (error) {
      this.logger.warn(
        { event: 'audit.write_failed', action: input.action, err: error },
        'Failed to write audit log entry',
      );
    }
  }

  async record(
    input: RecordAuditLogInput,
    manager?: EntityManager,
  ): Promise<AuditLogRecord> {
    const repository = this.repo(manager);
    // AI modified: pass plain column values to the insert and hydrate the returned record once.
    const columns = {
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
      detail: aiAudit.getStore()
        ? { ...input.detail, aiRunId: aiAudit.getStore() }
        : (input.detail ?? {}),
    };
    // AI modified: order failures and resets by the database clock after acquiring the account lock.
    // PostgreSQL's default now() dates concurrent attempts at transaction start, before the wait.
    const inserted = await repository
      .createQueryBuilder()
      .insert()
      .values({
        ...columns,
        detail: () => ':auditDetail',
        createdAt: () => 'clock_timestamp()',
      })
      .setParameter('auditDetail', columns.detail)
      .returning(['id', 'createdAt'])
      .execute();
    return toAuditLogRecord(
      repository.merge(repository.create(columns), inserted.generatedMaps[0]!),
    );
  }

  async activityOverview(days: number, actorId: string | null) {
    const today = new Date().toISOString().slice(0, 10);
    const start = new Date(today + 'T00:00:00Z');
    start.setUTCDate(start.getUTCDate() - days + 1);
    const rows = await this.auditLogs.query<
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
  // AI modified: login and the security panel share the same rolling window and reset events.
  private readonly activeFailures = `SELECT f.* FROM audit_logs f
    WHERE f.actor_user_id IS NOT NULL AND f.action IN ('auth.login','auth.unlock_screen','auth.security_verification') AND f.status='failure'
      AND f.detail->>'reason' IN ('INVALID_CREDENTIALS','INVALID_TOTP','INVALID_CURRENT_PASSWORD') AND f.created_at > $1::timestamptz
      AND NOT EXISTS (SELECT 1 FROM audit_logs r WHERE r.status='success' AND r.created_at >= f.created_at
        AND ((r.action IN ('auth.login','auth.unlock_screen','auth.password_recovered','auth.factors_updated') AND r.actor_user_id=f.actor_user_id)
        OR (r.action='admin.login_unlocked' AND r.target_id=f.actor_user_id::text)))`;

  async loginSecurityOverview(
    threshold: number,
    now: Date,
    actorIds?: readonly string[],
  ) {
    const windowStart = new Date(now.getTime() - 15 * 60_000);
    const accounts = await this.auditLogs.query<
      {
        userId: string;
        username: string;
        failedCount: number;
        locked: boolean;
        unlocksAt: Date | null;
        lastFailedAt: Date;
        lastIpAddress: string;
      }[]
    >(
      `WITH failures AS (${this.activeFailures} AND ($2::uuid[] IS NULL OR f.actor_user_id=ANY($2)))
       SELECT actor_user_id AS "userId",(array_agg(actor_username ORDER BY created_at DESC))[1] AS username,
       count(*)::int AS "failedCount",count(*) >= $3::int AS locked,
       (array_agg(created_at ORDER BY created_at DESC))[$3::int] + interval '15 minutes' AS "unlocksAt",
       max(created_at) AS "lastFailedAt",(array_agg(ip_address ORDER BY created_at DESC))[1] AS "lastIpAddress"
       FROM failures GROUP BY actor_user_id ORDER BY count(*) DESC,max(created_at) DESC`,
      [windowStart, actorIds ?? null, threshold],
    );
    const [summary] = await this.auditLogs.query<
      { failedAttempts: number; sourceIps: number }[]
    >(
      `SELECT count(*)::int AS "failedAttempts",count(DISTINCT nullif(ip_address,''))::int AS "sourceIps" FROM audit_logs
       WHERE action IN ('auth.login','auth.unlock_screen','auth.security_verification') AND status='failure' AND created_at >= $1 AND ($2::uuid[] IS NULL OR actor_user_id=ANY($2))`,
      [new Date(now.getTime() - 86400000), actorIds ?? null],
    );
    return {
      accounts,
      threshold,
      lockedAccounts: accounts.filter((account) => account.locked).length,
      failedAttempts: summary?.failedAttempts ?? 0,
      sourceIps: summary?.sourceIps ?? 0,
    };
  }

  async recentFailedLogins(
    userId: string,
    now: Date,
    manager: EntityManager,
  ): Promise<number> {
    const rows = await manager.query<{ count: number }[]>(
      `SELECT count(*)::int AS count FROM (${this.activeFailures} AND f.actor_user_id=$2) failures`,
      [new Date(now.getTime() - 15 * 60_000), userId],
    );
    return rows[0]?.count ?? 0;
  }
  private filteredLogs(
    query: Omit<AuditLogListQuery, 'page' | 'pageSize'>,
    manager?: EntityManager,
  ) {
    const qb = this.repo(manager).createQueryBuilder('log');
    if (query.actorIds)
      qb.andWhere('log.actorUserId = ANY(:actorIds)', {
        actorIds: query.actorIds,
      });
    if (query.reason)
      qb.andWhere("log.detail->>'reason' = :reason", { reason: query.reason });
    if (query.ipAddress)
      qb.andWhere('log.ipAddress = :ip', { ip: query.ipAddress });
    if (query.actorUserId?.trim()) {
      qb.andWhere('log.actorUserId = :actorUserId', {
        actorUserId: query.actorUserId.trim(),
      });
    }
    if (query.keyword?.trim()) {
      const pattern = `%${escapeLikePattern(query.keyword.trim().toLowerCase())}%`;
      qb.andWhere(
        "(LOWER(log.actorUsername) LIKE :pattern ESCAPE '\\' OR LOWER(log.actorDisplayName) LIKE :pattern ESCAPE '\\' OR LOWER(log.targetLabel) LIKE :pattern ESCAPE '\\' OR LOWER(log.ipAddress) LIKE :pattern ESCAPE '\\')",
        { pattern },
      );
    }
    if (query.actions)
      qb.andWhere('log.action IN (:...actions)', { actions: query.actions });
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
    return qb.orderBy('log.createdAt', 'DESC').addOrderBy('log.id', 'DESC');
  }

  async exportLogs(
    query: Omit<AuditLogListQuery, 'page' | 'pageSize'>,
    limit: number,
  ) {
    const entities = await this.filteredLogs(query).take(limit).getMany();
    return entities.map(toAuditLogRecord);
  }

  async listLogs(
    query: AuditLogListQuery,
    manager?: EntityManager,
  ): Promise<AuditLogListResult> {
    const qb = this.filteredLogs(query, manager)
      .skip((query.page - 1) * query.pageSize)
      .take(query.pageSize);
    const [entities, total] = await qb.getManyAndCount();
    return {
      records: entities.map(toAuditLogRecord),
      total,
    };
  }
}

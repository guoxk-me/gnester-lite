import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';
import { AppError } from '../../common/app-error.js';
import { ERROR_CODES } from '../../common/error-codes.js';
import { generateOpaqueToken, hashToken } from '../../common/tokens.js';
import { SessionEntity } from './session.entity.js';
import {
  SESSION_POLICY,
  type CreatedSession,
  type CreateSessionInput,
  type SessionRecord,
  type SessionSummary,
} from './sessions.types.js';

function toSessionRecord(entity: SessionEntity): SessionRecord {
  return {
    id: entity.id,
    userId: entity.userId,
    authContext: entity.authContext,
    remember: entity.remember,
    idleExpiresAt: entity.idleExpiresAt,
    absoluteExpiresAt: entity.absoluteExpiresAt,
    lastActiveAt: entity.lastActiveAt,
    userAgent: entity.userAgent,
    ipAddress: entity.ipAddress,
    createdAt: entity.createdAt,
  };
}

@Injectable()
export class SessionsService {
  constructor(
    @InjectRepository(SessionEntity)
    private readonly sessions: Repository<SessionEntity>,
  ) {}

  // AI modified: session revocations must roll back with the account change that triggered them.
  private repo(manager?: EntityManager): Repository<SessionEntity> {
    return manager?.getRepository(SessionEntity) ?? this.sessions;
  }

  countActiveSessions(manager: EntityManager): Promise<number> {
    return this.repo(manager)
      .createQueryBuilder('session')
      .where('session.revokedAt IS NULL')
      .andWhere('session.idleExpiresAt > CURRENT_TIMESTAMP')
      .andWhere('session.absoluteExpiresAt > CURRENT_TIMESTAMP')
      .getCount();
  }

  async createSession(
    input: CreateSessionInput,
    manager?: EntityManager,
  ): Promise<CreatedSession> {
    const now = input.now ?? new Date();
    const idleMs = input.remember
      ? SESSION_POLICY.rememberIdleMs
      : (input.idleMinutes ?? 480) * 60_000;
    const absoluteMs = input.remember
      ? (input.rememberDays ?? 30) * 86400000
      : SESSION_POLICY.ordinaryAbsoluteMs;
    const rawToken = generateOpaqueToken(32);
    const authContext = generateOpaqueToken(18);
    const repository = this.repo(manager);
    const entity = repository.create({
      userId: input.userId,
      tokenHash: hashToken(rawToken),
      authContext,
      remember: input.remember,
      idleExpiresAt: new Date(now.getTime() + Math.min(idleMs, absoluteMs)),
      absoluteExpiresAt: new Date(now.getTime() + absoluteMs),
      lastActiveAt: now,
      userAgent: input.userAgent.slice(0, 255),
      ipAddress: input.ipAddress.slice(0, 64),
      revokedAt: null,
    });
    const saved = await repository.save(entity);
    return {
      session: toSessionRecord(saved),
      rawToken,
      cookieMaxAgeSeconds: input.remember
        ? Math.floor(absoluteMs / 1000)
        : undefined,
    };
  }

  async findActiveByRawToken(
    rawToken: string,
    now = new Date(),
    manager?: EntityManager,
  ): Promise<SessionRecord | null> {
    if (!rawToken) return null;
    const entity = await this.repo(manager)
      .createQueryBuilder('session')
      .where('session.tokenHash = :tokenHash', {
        tokenHash: hashToken(rawToken),
      })
      .andWhere('session.revokedAt IS NULL')
      .andWhere('session.idleExpiresAt > :now', { now })
      .andWhere('session.absoluteExpiresAt > :now', { now })
      .getOne();
    return entity ? toSessionRecord(entity) : null;
  }

  async touchActivity(
    session: SessionRecord,
    now = new Date(),
    manager?: EntityManager,
  ): Promise<void> {
    const issuedIdleMs =
      session.idleExpiresAt.getTime() - session.lastActiveAt.getTime();
    if (
      now.getTime() - session.lastActiveAt.getTime() <
      Math.min(issuedIdleMs / 2, SESSION_POLICY.activityThrottleMs)
    ) {
      return;
    }
    await this.renewIdleDeadline(session, now, manager);
  }

  async renewIdleDeadline(
    session: SessionRecord,
    now = new Date(),
    manager?: EntityManager,
  ): Promise<boolean> {
    // AI modified: only the same active session can renew; concurrent activity can only move deadlines forward.
    const renewal = await this.repo(manager)
      .createQueryBuilder()
      .update(SessionEntity)
      .set({
        lastActiveAt: () => 'GREATEST(last_active_at, :now)',
        idleExpiresAt: () =>
          'LEAST(absolute_expires_at, GREATEST(last_active_at, :now) + (idle_expires_at - last_active_at))',
      })
      .where('id = :id', { id: session.id })
      .andWhere('auth_context = :context', { context: session.authContext })
      .andWhere('revoked_at IS NULL')
      .andWhere('absolute_expires_at > :now AND idle_expires_at > :now', {
        now,
      })
      .execute();
    return renewal.affected === 1;
  }

  async rotateToken(
    sessionId: string,
    now = new Date(),
    manager?: EntityManager,
  ): Promise<{ rawToken: string; remember: boolean; absoluteExpiresAt: Date }> {
    const repository = this.repo(manager);
    const entity = await repository.findOne({ where: { id: sessionId } });
    if (!entity || entity.revokedAt) {
      throw new AppError({
        status: 401,
        code: ERROR_CODES.SESSION_EXPIRED,
        message: '会话已失效，请重新登录',
      });
    }
    const rawToken = generateOpaqueToken(32);
    const result = await repository
      .createQueryBuilder()
      .update(SessionEntity)
      .set({
        tokenHash: hashToken(rawToken),
        lastActiveAt: now,
        idleExpiresAt: new Date(
          Math.min(
            entity.absoluteExpiresAt.getTime(),
            now.getTime() +
              entity.idleExpiresAt.getTime() -
              entity.lastActiveAt.getTime(),
          ),
        ),
      })
      .where('id = :id', { id: sessionId })
      .andWhere(
        'revoked_at IS NULL AND absolute_expires_at > :now AND idle_expires_at > :now',
        { now },
      )
      .execute();
    if (!result.affected) {
      throw new AppError({
        status: 401,
        code: ERROR_CODES.SESSION_EXPIRED,
        message: '会话已失效，请重新登录',
      });
    }
    return {
      rawToken,
      remember: entity.remember,
      absoluteExpiresAt: entity.absoluteExpiresAt,
    };
  }

  async listUserSessions(
    userId: string,
    currentSessionId: string,
    now = new Date(),
    manager?: EntityManager,
  ): Promise<readonly SessionSummary[]> {
    const entities = await this.repo(manager)
      .createQueryBuilder('session')
      .where('session.userId = :userId', { userId })
      .andWhere('session.revokedAt IS NULL')
      .andWhere('session.idleExpiresAt > :now', { now })
      .andWhere('session.absoluteExpiresAt > :now', { now })
      .orderBy('session.lastActiveAt', 'DESC')
      .getMany();
    return entities.map((entity) => ({
      id: entity.id,
      remember: entity.remember,
      current: entity.id === currentSessionId,
      userAgent: entity.userAgent,
      ipAddress: entity.ipAddress,
      lastActiveAt: entity.lastActiveAt.toISOString(),
      idleExpiresAt: entity.idleExpiresAt.toISOString(),
      absoluteExpiresAt: entity.absoluteExpiresAt.toISOString(),
      createdAt: entity.createdAt.toISOString(),
    }));
  }

  async revokeById(
    sessionId: string,
    userId: string,
    now = new Date(),
    manager?: EntityManager,
  ): Promise<boolean> {
    const result = await this.repo(manager)
      .createQueryBuilder()
      .update(SessionEntity)
      .set({ revokedAt: now })
      .where('id = :sessionId', { sessionId })
      .andWhere('user_id = :userId', { userId })
      .andWhere('revoked_at IS NULL')
      .execute();
    return Boolean(result.affected);
  }

  async revokeOtherSessions(
    userId: string,
    keepSessionId: string,
    now = new Date(),
    manager?: EntityManager,
  ): Promise<number> {
    const result = await this.repo(manager)
      .createQueryBuilder()
      .update(SessionEntity)
      .set({ revokedAt: now })
      .where('user_id = :userId', { userId })
      .andWhere('id != :keepSessionId', { keepSessionId })
      .andWhere('revoked_at IS NULL')
      .execute();
    return result.affected ?? 0;
  }

  async revokeAllForUser(
    userId: string,
    now = new Date(),
    manager?: EntityManager,
  ): Promise<number> {
    const result = await this.repo(manager)
      .createQueryBuilder()
      .update(SessionEntity)
      .set({ revokedAt: now })
      .where('user_id = :userId', { userId })
      .andWhere('revoked_at IS NULL')
      .execute();
    return result.affected ?? 0;
  }

  async listActiveSessions(
    now = new Date(),
    manager?: EntityManager,
  ): Promise<readonly SessionRecord[]> {
    const entities = await this.repo(manager)
      .createQueryBuilder('session')
      .where('session.revokedAt IS NULL')
      .andWhere('session.idleExpiresAt > :now', { now })
      .andWhere('session.absoluteExpiresAt > :now', { now })
      .orderBy('session.lastActiveAt', 'DESC')
      .getMany();
    return entities.map(toSessionRecord);
  }

  async findById(
    sessionId: string,
    manager?: EntityManager,
  ): Promise<SessionRecord | null> {
    const entity = await this.repo(manager).findOne({
      where: { id: sessionId },
    });
    return entity ? toSessionRecord(entity) : null;
  }

  async revokeAnyById(
    sessionId: string,
    now = new Date(),
    manager?: EntityManager,
  ): Promise<boolean> {
    const result = await this.repo(manager)
      .createQueryBuilder()
      .update(SessionEntity)
      .set({ revokedAt: now })
      .where('id = :sessionId', { sessionId })
      .andWhere('revoked_at IS NULL')
      .execute();
    return Boolean(result.affected);
  }
}

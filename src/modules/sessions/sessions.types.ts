export const SESSION_POLICY = {
  ordinaryIdleMs: 8 * 60 * 60 * 1000,
  ordinaryAbsoluteMs: 24 * 60 * 60 * 1000,
  rememberIdleMs: 7 * 24 * 60 * 60 * 1000,
  rememberAbsoluteMs: 30 * 24 * 60 * 60 * 1000,
  activityThrottleMs: 5 * 60 * 1000,
} as const;

export interface SessionRecord {
  readonly id: string;
  readonly userId: string;
  readonly authContext: string;
  readonly remember: boolean;
  readonly idleExpiresAt: Date;
  readonly absoluteExpiresAt: Date;
  readonly lastActiveAt: Date;
  readonly userAgent: string;
  readonly ipAddress: string;
  readonly createdAt: Date;
}

export interface SessionSummary {
  readonly id: string;
  readonly remember: boolean;
  readonly current: boolean;
  readonly userAgent: string;
  readonly ipAddress: string;
  readonly lastActiveAt: string;
  readonly idleExpiresAt: string;
  readonly absoluteExpiresAt: string;
  readonly createdAt: string;
}

export interface CreateSessionInput {
  readonly idleMinutes?: number;
  readonly rememberDays?: number;
  readonly userId: string;
  readonly remember: boolean;
  readonly userAgent: string;
  readonly ipAddress: string;
  readonly now?: Date;
}

export interface CreatedSession {
  readonly session: SessionRecord;
  readonly rawToken: string;
  readonly cookieMaxAgeSeconds?: number;
}

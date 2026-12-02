import {
  Inject,
  Injectable,
  type BeforeApplicationShutdown,
  type MessageEvent,
} from '@nestjs/common';
import {
  EMPTY,
  Observable,
  Subject,
  concatMap,
  defer,
  finalize,
  interval,
  map,
  merge,
  startWith,
  takeUntil,
  takeWhile,
} from 'rxjs';
import { NotificationsService } from '../notifications/notifications.service.js';
import { AuthSessionService } from './auth-session.service.js';
import type { SessionRecord } from '../sessions/sessions.types.js';

interface NotificationPreview {
  readonly id: string;
  readonly title: string;
  readonly category: string;
}
type InboxUpdate =
  | { kind: 'unread'; latest?: NotificationPreview }
  | { kind: 'heartbeat' };

@Injectable()
export class NotificationStreamService implements BeforeApplicationShutdown {
  private readonly connections = new Map<string, Set<Subject<InboxUpdate>>>();
  private readonly shutdown = new Subject<void>();
  private stopping = false;

  constructor(
    @Inject(AuthSessionService) private readonly auth: AuthSessionService,
    @Inject(NotificationsService)
    private readonly notifications: NotificationsService,
  ) {}

  open(
    session: Pick<SessionRecord, 'userId' | 'authContext'>,
    token: string,
  ): Observable<MessageEvent> {
    const userId = session.userId;
    return defer(() => {
      if (this.stopping) return EMPTY;
      const changes = new Subject<InboxUpdate>();
      const listeners =
        this.connections.get(userId) ?? new Set<Subject<InboxUpdate>>();
      listeners.add(changes);
      this.connections.set(userId, listeners);
      const heartbeat = interval(25_000).pipe(
        map((): InboxUpdate => ({ kind: 'heartbeat' })),
      );
      const initial: InboxUpdate = { kind: 'unread' };
      return merge(changes, heartbeat).pipe(
        startWith(initial),
        concatMap(async (update): Promise<MessageEvent | null> => {
          // AI modified: recheck revocation, token rotation and idle expiry before sending private information.
          const current = await this.auth.resolvePrincipal(token, {
            touchActivity: false,
          });
          if (
            !current ||
            current.user.id !== userId ||
            current.user.mustChangePassword ||
            current.session.authContext !== session.authContext
          )
            return null;
          if (update.kind === 'heartbeat') return { comment: 'keepalive' };
          const unreadCount = await this.notifications.getUnreadCount(userId);
          return {
            type: 'unread_updated',
            data: {
              type: 'unread_updated',
              unreadCount,
              latest: update.latest,
            },
          };
        }),
        takeWhile((message): message is MessageEvent => message !== null),
        takeUntil(this.shutdown),
        finalize(() => {
          listeners.delete(changes);
          if (!listeners.size) this.connections.delete(userId);
        }),
      );
    });
  }

  unreadChanged(userIds: readonly string[], latest?: NotificationPreview) {
    for (const userId of userIds) {
      for (const listener of this.connections.get(userId) ?? []) {
        listener.next({ kind: 'unread', latest });
      }
    }
  }

  beforeApplicationShutdown() {
    // AI modified: release persistent HTTP responses before Nest waits for its HTTP server to close.
    this.stopping = true;
    this.shutdown.next();
    this.shutdown.complete();
  }
}

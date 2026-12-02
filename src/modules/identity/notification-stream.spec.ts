import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import type { MessageEvent } from '@nestjs/common';
import { NotificationsService } from '../notifications/notifications.service.js';
import { AuthSessionService } from './auth-session.service.js';
import { NotificationStreamService } from './notification-stream.service.js';

it('publishes to active recipient sessions only and closes streams on revocation and shutdown', async () => {
  vi.useFakeTimers();
  const tokenOwner = new Map([
    ['alice-token', 'alice'],
    ['bob-token', 'bob'],
  ]);
  const resolvePrincipal = vi.fn(
    async (token: string, _options: { touchActivity: boolean }) => {
      const userId = tokenOwner.get(token);
      return userId
        ? {
            user: { id: userId, mustChangePassword: false },
            session: { authContext: userId },
          }
        : null;
    },
  );
  const getUnreadCount = vi.fn(async (id: string) => (id === 'alice' ? 2 : 3));
  const module = await Test.createTestingModule({
    providers: [
      NotificationStreamService,
      { provide: AuthSessionService, useValue: { resolvePrincipal } },
      { provide: NotificationsService, useValue: { getUnreadCount } },
    ],
  }).compile();
  try {
    const streams = module.get(NotificationStreamService);
    const alice: MessageEvent[] = [],
      bob: MessageEvent[] = [];
    const aliceConnection = streams
      .open({ userId: 'alice', authContext: 'alice' }, 'alice-token')
      .subscribe((frame) => alice.push(frame));
    const bobConnection = streams
      .open({ userId: 'bob', authContext: 'bob' }, 'bob-token')
      .subscribe((frame) => bob.push(frame));
    await vi.advanceTimersByTimeAsync(0);
    expect(alice[0]?.data).toMatchObject({ unreadCount: 2 });
    expect(bob[0]?.data).toMatchObject({ unreadCount: 3 });
    const latest = { id: 'new', title: 'Private', category: 'announcement' };
    streams.unreadChanged(['bob'], latest);
    await vi.advanceTimersByTimeAsync(0);
    expect(alice).toHaveLength(1);
    expect(bob[1]).toMatchObject({ type: 'unread_updated', data: { latest } });
    await vi.advanceTimersByTimeAsync(25_000);
    expect(alice.at(-1)).toEqual({ comment: 'keepalive' });
    expect(bob.at(-1)).toEqual({ comment: 'keepalive' });
    tokenOwner.delete('bob-token');
    streams.unreadChanged(['bob'], latest);
    await vi.advanceTimersByTimeAsync(0);
    expect(bobConnection.closed).toBe(true);
    expect(bob).toHaveLength(3);
    expect(
      resolvePrincipal.mock.calls.every(
        (call) => call[1]?.touchActivity === false,
      ),
    ).toBe(true);
    streams.beforeApplicationShutdown();
    expect(aliceConnection.closed).toBe(true);
    const reads = getUnreadCount.mock.calls.length;
    streams.unreadChanged(['alice', 'bob'], latest);
    await vi.advanceTimersByTimeAsync(25_000);
    expect(getUnreadCount).toHaveBeenCalledTimes(reads);
  } finally {
    vi.useRealTimers();
    await module.close();
  }
});

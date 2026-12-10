import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildNotice, type Notice } from '../core/live';
import { askPermission, currentPermission, showNotice } from '../ui/lib/notify';
import { humanPrompt, T0 } from './jsonl';
import { liveReq, liveSession, WAKE_1H } from './liveFixtures';
import { MIN } from './replayFixtures';

// Spec Behaviour 31 and 32. When a pending notify reaches zero, the open tab (with permission) shows
// a browser notification with the project name, the minutes left before cold (or "cold since
// <time>") and the wake costs. If the user refuses permission, the hook is unable to notify. The
// browser's Notification is the external boundary the bundle declares; it is faked here (Ruling 12).
// Price: $3 per million, C = 100,000, 1-hour window: wake now $0.03, after expiry $0.60.

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

interface Shown {
  title: string;
  body: string;
}

/** Installs a fake browser Notification with the given permission; returns what it is asked to show. */
function fakeNotification(permission: NotificationPermission, answer: NotificationPermission = permission): Shown[] {
  const shown: Shown[] = [];
  class FakeNotification {
    static permission: NotificationPermission = permission;
    static requestPermission(): Promise<NotificationPermission> {
      FakeNotification.permission = answer;
      return Promise.resolve(answer);
    }
    onclick: ((event: unknown) => void) | null = null;
    onclose: ((event: unknown) => void) | null = null;
    onerror: ((event: unknown) => void) | null = null;
    onshow: ((event: unknown) => void) | null = null;
    readonly title: string;
    readonly body: string;
    constructor(title: string, options?: NotificationOptions) {
      this.title = title;
      this.body = options?.body ?? '';
      shown.push({ title, body: this.body });
    }
    close(): void {
      return undefined;
    }
  }
  vi.stubGlobal('Notification', FakeNotification);
  vi.stubGlobal('window', globalThis);
  return shown;
}

/** The notice of a session that ended its turn at T0 after a 1-hour write, fired at `at`; the clock is pinned to `at`. */
function noticeAt(at: number): Notice {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(at);
  const notice = buildNotice(liveSession([humanPrompt(T0 - MIN), liveReq('msg_1', T0, WAKE_1H, 'end_turn')]), at);
  if (notice === null) throw new Error('the fixture session gives no notice');
  return notice;
}

const textOf = (s: Shown): string => `${s.title} ${s.body}`.toLowerCase();

describe('showNotice', () => {
  it('shows one browser notification for a fired notify', () => {
    const shown = fakeNotification('granted');

    showNotice(noticeAt(T0 + 10 * MIN));

    expect(shown.length).toBe(1);
  });

  it('shows the project and both wake costs in the notification', () => {
    const shown = fakeNotification('granted');

    showNotice(noticeAt(T0 + 10 * MIN));

    const text = shown.map(textOf).join(' ');
    expect(['proj-a', '$0.03', '$0.60'].filter((v) => !text.includes(v))).toEqual([]);
  });

  // Ruling 13: 10 minutes after the 1-hour write, 50 minutes are left before cold.
  it('shows the minutes left before cold in the notification', () => {
    const shown = fakeNotification('granted');

    showNotice(noticeAt(T0 + 10 * MIN));

    expect(shown.map(textOf).join(' ')).toContain('50');
  });

  it('shows cold since in the notification of a session already cold', () => {
    const shown = fakeNotification('granted');

    showNotice(noticeAt(T0 + 61 * MIN));

    expect(shown.map(textOf).join(' ')).toContain('cold since');
  });

  // Data flow "Notify fire" step 3: an open tab with permission shows the notification.
  it('shows no notification without permission', () => {
    const shown = fakeNotification('denied');

    showNotice(noticeAt(T0 + 10 * MIN));

    expect(shown.length).toBe(0);
  });
});

describe('notification permission', () => {
  it('reports a refused permission as denied', () => {
    fakeNotification('denied');

    expect(currentPermission()).toBe('denied');
  });

  it('returns denied when the user refuses the permission request', async () => {
    fakeNotification('default', 'denied');

    expect(await askPermission()).toBe('denied');
  });
});

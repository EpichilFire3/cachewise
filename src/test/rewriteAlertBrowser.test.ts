import { afterEach, describe, expect, it, vi } from 'vitest';
import { sessionFragment } from '../core/focus';
import { buildNotice, type Notice, type RewriteAlert } from '../core/live';
import { showAlert, showNotice } from '../ui/lib/notify';
import { humanPrompt, T0 } from './jsonl';
import { liveReq, liveSession, WAKE_1H } from './liveFixtures';
import { MIN } from './replayFixtures';

// Ticket #39 AC6 in the browser: a session's newer rewrite alert replaces its older one and never the
// notify's own notification; alerts are one per session. Replacement is the Notification tag (ledger
// Ruling 9). The browser's Notification is the external boundary the bundle declares, faked here as
// liveFixtures.ts fakes it, keeping the tag each notification was given.

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

interface Made {
  title: string;
  tag: string | undefined;
}

/** A fake browser Notification holding the given permission; returns what it is asked to show, with each tag. */
function taggedNotification(permission: NotificationPermission): Made[] {
  const made: Made[] = [];
  class FakeNotification {
    static permission: NotificationPermission = permission;
    static requestPermission(): Promise<NotificationPermission> {
      return Promise.resolve(permission);
    }
    onclick: ((event: unknown) => void) | null = null;
    onclose: ((event: unknown) => void) | null = null;
    onerror: ((event: unknown) => void) | null = null;
    onshow: ((event: unknown) => void) | null = null;
    readonly title: string;
    readonly body: string;
    readonly tag: string;
    constructor(title: string, options?: NotificationOptions) {
      this.title = title;
      this.body = options?.body ?? '';
      this.tag = options?.tag ?? '';
      made.push({ title, tag: options?.tag });
    }
    close(): void {
      return undefined;
    }
  }
  vi.stubGlobal('Notification', FakeNotification);
  vi.stubGlobal('window', globalThis);
  return made;
}

const alertFor = (sessionId: string, title: string): RewriteAlert => ({ sessionId, title, body: '50,000 tokens rewritten: model switch' });

/** The notice of sess-1, which ended its turn at T0 after a 1-hour write, fired 10 minutes later; the clock is pinned there. */
function noticeOfSess1(): Notice {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(T0 + 10 * MIN);
  const notice = buildNotice(liveSession([humanPrompt(T0 - MIN), liveReq('msg_1', T0, WAKE_1H, 'end_turn')]), T0 + 10 * MIN);
  if (notice === null) throw new Error('the fixture session gives no notice');
  return notice;
}

describe('showAlert', () => {
  it('gives two alerts of one session the same tag', () => {
    const made = taggedNotification('granted');

    showAlert(alertFor('sess-1', 'Older alert'));
    showAlert(alertFor('sess-1', 'Newer alert'));

    expect(made.map((m) => m.tag)).toEqual([expect.stringMatching(/./) as unknown, made[0]?.tag]);
  });

  it('gives alerts of two sessions different tags', () => {
    const made = taggedNotification('granted');

    showAlert(alertFor('sess-1', 'First session'));
    showAlert(alertFor('sess-2', 'Second session'));

    expect(new Set(made.map((m) => m.tag)).size).toBe(2);
  });

  it('gives an alert a tag other than the notify notification of its session', () => {
    const made = taggedNotification('granted');
    const notice = noticeOfSess1();

    showNotice(notice);
    showAlert(alertFor(notice.sessionId, 'Alert'));

    expect(made[1]?.tag).not.toBe(made[0]?.tag);
  });

  const permissions: { permission: NotificationPermission; shown: boolean }[] = [
    { permission: 'granted', shown: true },
    { permission: 'denied', shown: false },
  ];

  it.each(permissions)('answers $shown for whether it showed the alert under permission $permission', ({ permission, shown }) => {
    taggedNotification(permission);

    expect(showAlert(alertFor('sess-1', 'Alert'))).toBe(shown);
  });
});

// Ticket #39 AC7 in the browser: "Given a click on an alert, then that session's page opens in cachewise."
// The page is observed where the bundle says a click lands: window.location.hash, against the fragment
// sessionFragment writes for the session's detail page. The fake location keeps a hash as a browser does,
// with its leading '#', so either way of writing the fragment reads the same (ledger Ruling 11).

interface Clickable {
  onclick: ((this: unknown, event: Event) => unknown) | null;
}

/** As a browser keeps location.hash: '' when unset, else with one leading '#'. */
const asHash = (fragment: string): string => (fragment === '' || fragment.startsWith('#') ? fragment : `#${fragment}`);

/** A fake Notification under a granted permission keeping every notification made, and a fake location whose hash starts empty. */
function clickableNotification(): { made: Clickable[]; location: { hash: string } } {
  const made: Clickable[] = [];
  class FakeNotification {
    static permission: NotificationPermission = 'granted';
    static requestPermission(): Promise<NotificationPermission> {
      return Promise.resolve('granted');
    }
    onclick: ((this: unknown, event: Event) => unknown) | null = null;
    onclose: ((event: unknown) => void) | null = null;
    onerror: ((event: unknown) => void) | null = null;
    onshow: ((event: unknown) => void) | null = null;
    readonly title: string;
    readonly body: string;
    readonly tag: string;
    constructor(title: string, options?: NotificationOptions) {
      this.title = title;
      this.body = options?.body ?? '';
      this.tag = options?.tag ?? '';
      made.push(this);
    }
    close(): void {
      return undefined;
    }
  }
  let hash = '';
  const location = {
    get hash(): string {
      return hash;
    },
    set hash(value: string) {
      hash = asHash(value);
    },
  };
  vi.stubGlobal('Notification', FakeNotification);
  vi.stubGlobal('location', location);
  vi.stubGlobal('focus', () => undefined);
  vi.stubGlobal('window', globalThis);
  return { made, location };
}

function click(n: Clickable | undefined): void {
  if (n === undefined) throw new Error('no notification was made');
  if (n.onclick === null) throw new Error('the notification has no click handler');
  n.onclick.call(n, new Event('click'));
}

describe('a click on a browser alert', () => {
  it('opens the detail page of the session the alert names', () => {
    const { made, location } = clickableNotification();

    showAlert(alertFor('sess-42', 'Alert'));
    click(made[0]);

    expect(location.hash).toBe(asHash(sessionFragment('sess-42')));
  });

  it('opens the page of the session of the alert clicked when two sessions have one each', () => {
    const { made, location } = clickableNotification();

    showAlert(alertFor('sess-1', 'First session'));
    showAlert(alertFor('sess-2', 'Second session'));
    click(made[0]);

    expect(location.hash).toBe(asHash(sessionFragment('sess-1')));
  });
});

import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveCard as Card } from '../core/live';
import { parseReport, type Receipts, type StatusLineReport } from '../core/statusLine';
import type { LiveResponse } from '../server/liveRoutes';
import type { LiveSettings as Settings } from '../server/liveSettings';
import { LiveCard } from '../ui/components/LiveCard';
import { LiveSettings } from '../ui/screens/LiveSettings';
import { Setup } from '../ui/screens/Setup';
import { HOUR, SEC, T0 } from './jsonl';
import { fakeNotification, textOf } from './liveFixtures';
import { MIN } from './replayFixtures';
import { renderSeeded } from './screens';
import { connectionRows } from './settingRows';
import { cardAt, NOW } from './shellFixtures';

// Spec ui-declutter-and-cache-actions Behaviour 66 (Settings shows whether each route is connected) and 33 (Setup
// shows the status line snippet with its caveats); spec cachewise-others Addendum 1: Behaviour 38 (a live card
// holding a report shows "Claude Code says ..." beside its own countdown, the miss line and the "differs" mark),
// Failure 43 and 44 (the not-named texts). Settings and the card are rendered from a LiveResponse and a LiveCard
// as liveScreens.test.ts and warmExposure.test.ts render them; the browser's Notification is faked for Settings,
// as liveScreens.test.ts does. The local time zone is UTC (pinned with vi.stubEnv, ledger Ruling S1): T0 is 10:00:00.
// Text is read with whitespace before "," ":" and ";" dropped (ledger Ruling S5).

beforeEach(() => {
  vi.stubEnv('TZ', 'UTC');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const FULL_ID = '3f2b1c9e-8d4a-4e6f-9b1a-2c3d4e5f6a7b';

/** The text a reader sees, with whitespace before "," ":" and ";" dropped. */
function said(markup: string): string {
  return textOf(markup).replace(/\s+([,:;])/g, '$1');
}

const SNIPPET = JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'true' }] }] } });
const SNIPPET_POWERSHELL = JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'exit 0' }] }] } });
const STATUS_LINE_MARKER = 'statusline-form-qx7';
const STATUS_LINE_SNIPPET = JSON.stringify({ statusLine: { type: 'command', command: STATUS_LINE_MARKER } });

const SETTINGS: Settings = { hookRoute: true, notifyOn: false, notifyBeforeMinutes: 10, notifyChannel: 'browser', rewriteAlerts: true, notifyOnSince: T0 - MIN };

/** The server started at 09:58 (HH:MM). */
const STARTED = T0 - 2 * MIN;
/** A post arrived 5 s after 10:00; it reads 10:00 (spec ui-declutter Behaviour 4, ticket #93: a clock time is HH:MM). */
const POSTED = T0 + 5 * SEC;

function liveResponse(receipts: Receipts): LiveResponse {
  return {
    logDir: '/logs',
    found: true,
    now: NOW,
    cards: [],
    justCold: [],
    settings: SETTINGS,
    receipts,
    hookSnippet: SNIPPET,
    hookSnippetPowerShell: SNIPPET_POWERSHELL,
    statusLineSnippet: STATUS_LINE_SNIPPET,
  };
}

function settingsMarkup(receipts: Receipts): string {
  fakeNotification('granted');
  return renderSeeded([[['live'], liveResponse(receipts)]], createElement(LiveSettings), NOW);
}

const NO_RECEIPTS: Receipts = { startedAt: STARTED, hook: null, statusLine: null, firstHookAt: null, firstStatusLineAt: null };

/** The name of the session the receipts' posts named. */
const SESSION_NAME = 'Compaction study';

const HOOK_RECEIPT: Partial<Receipts> = { firstHookAt: POSTED, hook: { at: POSTED, sessionId: FULL_ID, sessionName: SESSION_NAME, outcome: 'read early' } };
const STATUS_LINE_RECEIPT: Partial<Receipts> = { firstStatusLineAt: POSTED, statusLine: { at: POSTED, sessionId: FULL_ID, sessionName: SESSION_NAME, outcome: 'kept' } };

const NOT_CONNECTED = { chip: 'not connected', setUp: '#/setup' };
const CONNECTED = { chip: 'connected 10:00', setUp: '#/setup' };

describe('Settings Connection', () => {
  // Spec ui-declutter-and-cache-actions Behaviour 66: two rows, "Status line" and "Hook", each with a chip "Not
  // connected" or "Connected <HH:MM>" and a "Set up" link to Setup.
  const rows: { given: string; receipts: Partial<Receipts>; shown: ReturnType<typeof connectionRows> }[] = [
    { given: 'no post', receipts: {}, shown: { statusLine: NOT_CONNECTED, hook: NOT_CONNECTED } },
    { given: 'a hook post', receipts: HOOK_RECEIPT, shown: { statusLine: NOT_CONNECTED, hook: CONNECTED } },
    { given: 'a status line report', receipts: STATUS_LINE_RECEIPT, shown: { statusLine: CONNECTED, hook: NOT_CONNECTED } },
  ];

  it.each(rows)('shows each row with its own status and a link to Setup given $given', ({ receipts, shown }) => {
    expect(connectionRows(settingsMarkup({ ...NO_RECEIPTS, ...receipts }))).toEqual(shown);
  });

  // Ticket #50 Behaviour 12: the session id appears in no visible text.
  it('shows no characters of a session id', () => {
    expect(said(settingsMarkup({ ...NO_RECEIPTS, ...HOOK_RECEIPT, ...STATUS_LINE_RECEIPT }))).not.toContain('3f2b1c9e');
  });
});

describe('the status line snippet', () => {
  const setupMarkup = (): string => renderSeeded([[['live'], liveResponse(NO_RECEIPTS)]], createElement(Setup), NOW);

  // Spec ui-declutter-and-cache-actions Behaviour 33 (a code block in each step of Setup) and 66 ("Settings holds no snippet").
  it('is on Setup and not in Settings', () => {
    expect({ setup: setupMarkup().includes(STATUS_LINE_MARKER), settings: settingsMarkup(NO_RECEIPTS).includes(STATUS_LINE_MARKER) }).toEqual({ setup: true, settings: false });
  });

  // Behaviour 33: the badge "Requires Claude Code <version>+" and "Replaces an existing status line."
  const caveats: { caveat: string }[] = [{ caveat: 'requires claude code 2.1.251+' }, { caveat: 'replaces an existing status line.' }];

  it.each(caveats)('has the caveat "$caveat" beside it', ({ caveat }) => {
    expect(said(setupMarkup())).toContain(caveat);
  });
});

// A card whose last request, a tool use at T0 (10:00), wrote 1-hour cache tokens, read at NOW = T0 + 2 min:
// its own window ends at 11:00 and its own countdown reads 58:00 (liveCardMarkup.test.ts).
const WORKING = cardAt('tool_use', NOW);

/** A report that agrees with WORKING: arrived 10:01:05, warm, 1-hour, expiring 11:00, 3 misses, last at 10:00. */
function report(patch: Partial<StatusLineReport> = {}): StatusLineReport {
  return {
    ttl: '1h',
    warm: true,
    expiresAt: T0 + HOUR,
    requests: 12,
    misses: 3,
    lastMissAt: T0 + 30 * SEC,
    lastMissCause: 'tools_changed',
    missCauses: [{ cause: 'tools_changed', count: 3 }],
    at: T0 + MIN + 5 * SEC,
    ...patch,
  };
}

function cardText(statusLine: StatusLineReport | null): string {
  const card: Card = { ...WORKING, statusLine };
  return said(renderSeeded([], createElement(LiveCard, { card }), NOW));
}

const DIFFERS = "differs from cachewise's reading";

describe('LiveCard status line report', () => {
  // Behaviour 38 quotes "Claude Code says (at <time>): <5-minute | 1-hour> window, expires <HH:MM>"; its first time is HH:MM too.
  it('shows the Claude Code says line on a card with a report', () => {
    expect(cardText(report())).toContain('claude code says (at 10:01): 1-hour window, expires 11:00');
  });

  // Behaviour 38 quotes "<n> misses; last miss <HH:MM>: <cause>".
  it('shows the miss line on a card with a report', () => {
    expect(cardText(report())).toContain('3 misses; last miss 10:00: tools_changed');
  });

  // Behaviour 38 quotes "no misses" when misses is 0.
  it('shows no misses on a card whose report counts 0 misses', () => {
    expect(cardText(report({ misses: 0, lastMissAt: null, lastMissCause: null, missCauses: [] }))).toContain('no misses');
  });

  // Behaviour 38: "beside cachewise's own countdown (which stays)".
  it("keeps cachewise's own 58:00 countdown on a card with a report", () => {
    expect(cardText(report())).toContain('58:00');
  });

  it('shows no Claude Code says line on a card with no report', () => {
    expect(cardText(null)).not.toContain('claude code says');
  });

  // Behaviour 38: "differs from cachewise's reading" when the two windows differ.
  it("marks differs from cachewise's reading when the windows differ", () => {
    expect(cardText(report({ ttl: '5m' }))).toContain(DIFFERS);
  });

  it('shows no differs mark when the report agrees', () => {
    expect(cardText(report())).not.toContain(DIFFERS);
  });

  // Failure 43 and 44 on the card. Two rows go through parseReport, the contract the server applies to what
  // the snippet posted: a ttl of the wrong type and a 41-character label.
  const notNamed: { given: string; statusLine: StatusLineReport; text: string }[] = [
    { given: 'names no window', statusLine: report({ ttl: null }), text: 'window not named' },
    { given: 'names no expiry', statusLine: report({ expiresAt: null }), text: 'expiry not named' },
    { given: 'names neither warmth nor expiry', statusLine: report({ warm: null, expiresAt: null }), text: 'warmth not named' },
    { given: 'names a miss with no cause', statusLine: report({ lastMissCause: null }), text: 'last miss 10:00, cause not named' },
    { given: 'names misses with neither time nor cause', statusLine: report({ lastMissAt: null, lastMissCause: null }), text: '3 misses, time and cause not named' },
    {
      given: 'carries a ttl of the wrong type',
      statusLine: parseReport({ ttl: 60, warm: true, expires_at: 1_796_734_800 }, T0 + MIN + 5 * SEC),
      text: 'window not named',
    },
    {
      given: 'carries a last_miss_cause of 41 characters',
      statusLine: parseReport(
        { ttl: '1h', warm: true, expires_at: 1_796_734_800, misses: 1, last_miss_at: 1_796_731_230, last_miss_cause: 'abcdefghijabcdefghijabcdefghijabcdefghijk' },
        T0 + MIN + 5 * SEC,
      ),
      text: 'cause not named',
    },
  ];

  it.each(notNamed)('shows $text on a card whose report $given', ({ statusLine, text }) => {
    expect(cardText(statusLine)).toContain(text);
  });
});

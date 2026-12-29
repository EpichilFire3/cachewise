import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveCard as Card } from '../core/live';
import type { Receipts, StatusLineReport } from '../core/statusLine';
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
// shows the status line snippet with its caveats); Behaviour 35 and 39 (ticket #98): a Live card keeps its own countdown
// and adds a "Claude Code says" row to its Cost breakdown only when that reading differs from cachewise's. Settings and
// the card are rendered from a LiveResponse and a LiveCard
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

// A Warm card whose last request, an end of turn at T0 (10:00), wrote 1-hour cache tokens, read at NOW = T0 + 2 min:
// its own window ends at 11:00 and its own countdown reads 58:00 (liveCardMarkup.test.ts).
const WARM = cardAt('end_turn', NOW);

/** A report that agrees with WARM: arrived 10:01:05, warm, 1-hour, expiring 11:00, 3 misses, last at 10:00. */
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
  const card: Card = { ...WARM, statusLine };
  return said(renderSeeded([], createElement(LiveCard, { card }), NOW));
}

describe('LiveCard status line report', () => {
  // Behaviour 35: the countdown of a Warm card is cachewise's own.
  it("keeps cachewise's own 58:00 countdown on a card with a report", () => {
    expect(cardText(report())).toContain('58:00');
  });

  // Behaviour 39: 'A row "Claude Code says" is added only when Claude Code's own reading differs from cachewise's.' A
  // report that names no window, warmth or expiry holds no reading that could differ.
  const rows: { given: string; statusLine: StatusLineReport | null; shown: boolean }[] = [
    { given: 'a report whose window differs', statusLine: report({ ttl: '5m' }), shown: true },
    { given: 'a report that agrees', statusLine: report(), shown: false },
    { given: 'a report that names no window, warmth or expiry', statusLine: report({ ttl: null, warm: null, expiresAt: null }), shown: false },
    { given: 'no report', statusLine: null, shown: false },
  ];

  it.each(rows)('has a Claude Code says row: $shown, given $given', ({ statusLine, shown }) => {
    expect(cardText(statusLine).includes('claude code says')).toBe(shown);
  });
});

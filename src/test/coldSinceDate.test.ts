import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildLiveCards, buildNotice, type LiveCard as Card, type Notice } from '../core/live';
import type { SessionView } from '../core/sessions';
import { formatDayTime } from '../core/wording';
import { LiveCard } from '../ui/components/LiveCard';
import { showNotice } from '../ui/lib/notify';
import { humanPrompt, SEC, T0 } from './jsonl';
import { fakeNotification, liveReq, liveSession, NO_ADVICE, WAKE_1H, WAKE_5M } from './liveFixtures';
import { MIN } from './replayFixtures';
import { renderSeeded } from './screens';
import { said, tableHeaded } from './statementText';

// Spec Behaviour 53 (Addendum 2): "cold since" carries day, month, then 24-hour time, in the browser's local
// time zone, in the form of spec ui-declutter Behaviour 4 (ticket #93), "27 Dec 14:17", in the notification. The local
// zone is set through TZ (Ruling 8); 24-hour time has two-digit hours as in the example (Ruling 7). Which instant <time>
// names is not specified, so the notification test asserts the date and a HH:MM time (Ruling 6). On a card just gone cold
// the sentence reads "Cold since <HH:MM>." (Behaviour 36, ticket #98) and a cold helper run's Cache cell reads "Cold"
// (Behaviour 39). T0 is Sat 5 Dec 2026, 10:00 UTC.

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('formatDayTime', () => {
  const rows: { iso: string; tz: string; text: string }[] = [
    { iso: '2025-12-11T14:05:00.000Z', tz: 'UTC', text: '11 Dec 14:05' },
    { iso: '2025-12-11T00:05:00.000Z', tz: 'UTC', text: '11 Dec 00:05' },
    { iso: '2025-12-11T14:05:00.000Z', tz: 'Asia/Kolkata', text: '11 Dec 19:35' },
    { iso: '2025-12-11T02:00:00.000Z', tz: 'America/New_York', text: '10 Dec 21:00' },
  ];

  it.each(rows)('reads $iso in $tz as $text', ({ iso, tz, text }) => {
    vi.stubEnv('TZ', tz);

    expect(formatDayTime(Date.parse(iso))).toBe(text);
  });
});

const COLD_SINCE_DATED = /cold since 5 dec \d{2}:\d{2}(?!:?\d)/;

function cardOf(view: SessionView, now: number): Card {
  const [card] = buildLiveCards([view], { 'sess-1': now - MIN }, { now, gate: () => NO_ADVICE, notifyDue: {} });
  if (card === undefined) throw new Error('the fixture session is not live');
  return card;
}

/** The notice of a session that ended its turn at T0 after a 1-hour write, fired at `at`; the clock is pinned to `at`. */
function noticeAt(at: number): Notice {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(at);
  const notice = buildNotice(liveSession([humanPrompt(T0 - MIN), liveReq('msg_1', T0, WAKE_1H, 'end_turn')]), at);
  if (notice === null) throw new Error('the fixture session gives no notice');
  return notice;
}

describe('cold since', () => {
  beforeEach(() => {
    vi.stubEnv('TZ', 'UTC');
  });

  it('reads cold since with the time on a card gone cold a minute ago', () => {
    const now = T0 + 61 * MIN;
    const card = cardOf(liveSession([humanPrompt(T0 - SEC), liveReq('msg_1', T0, WAKE_1H, 'end_turn')]), now);

    const markup = renderSeeded([], createElement(LiveCard, { card }), now);

    expect(said(markup)).toContain('cold since 11:00. the next message re-reads');
  });

  // The session works on (a tool use 2 minutes ago); its subagent run wrote 5-minute cache 52 minutes ago.
  it('reads Cold in the Cache cell of a cold helper run', () => {
    const now = T0 + 52 * MIN;
    const view = liveSession([humanPrompt(T0 - SEC), liveReq('msg_1', T0 + 50 * MIN, WAKE_1H, 'tool_use')], 'sess-1', [
      [liveReq('msg_a', T0, WAKE_5M, 'end_turn')],
    ]);
    const card = cardOf(view, now);

    const markup = renderSeeded([], createElement(LiveCard, { card }), now);

    expect(tableHeaded(markup, /^helper$/).rows.map((row) => row.at(-1))).toEqual(['cold']);
  });

  it('reads cold since with the date in the notification', () => {
    const shown = fakeNotification('granted');
    const notice = noticeAt(T0 + 61 * MIN);

    showNotice(notice);

    expect(shown.map((s) => `${s.title} ${s.body}`.toLowerCase()).join(' ')).toMatch(COLD_SINCE_DATED);
  });
});

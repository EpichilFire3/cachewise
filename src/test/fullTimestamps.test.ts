import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatTime } from '../core/wording';
import type { SessionsResponse } from '../server/app';
import { Sessions } from '../ui/screens/Sessions';
import { textOf } from './liveFixtures';
import { renderSeeded } from './screens';
import { NOW, sessionsResponse } from './themeScreens';

// ui-revision Behaviour 9 (ticket #48): every full timestamp reads as weekday, day, month and 24-hour
// time with seconds, in the browser's time zone: "Thu 11 Dec 17:47:05". formatTime is read as the
// full-timestamp formatter (ledger Ruling R3-1). The browser's zone is set through TZ, as
// coldSinceDate.test.ts sets it. 11 Dec 2025 is a Thursday.

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('formatTime', () => {
  const rows: { iso: string; tz: string; text: string }[] = [
    { iso: '2025-12-11T17:47:05.000Z', tz: 'UTC', text: 'Thu 11 Dec 17:47:05' },
    { iso: '2025-12-11T00:05:07.000Z', tz: 'UTC', text: 'Thu 11 Dec 00:05:07' },
    { iso: '2025-12-11T17:47:05.000Z', tz: 'Asia/Kolkata', text: 'Thu 11 Dec 23:17:05' },
    { iso: '2025-12-11T02:00:09.000Z', tz: 'America/New_York', text: 'Wed 10 Dec 21:00:09' },
  ];

  it.each(rows)('reads $iso in $tz as $text', ({ iso, tz, text }) => {
    vi.stubEnv('TZ', tz);

    expect(formatTime(Date.parse(iso))).toBe(text);
  });
});

describe('Sessions table', () => {
  const START = Date.parse('2025-12-11T17:47:05.000Z');

  const rows: { tz: string; text: string }[] = [
    { tz: 'UTC', text: 'thu 11 dec 17:47:05' },
    { tz: 'Asia/Kolkata', text: 'thu 11 dec 23:17:05' },
  ];

  it.each(rows)('shows the start of a session as weekday, day, month and time with seconds in $tz', ({ tz, text }) => {
    vi.stubEnv('TZ', tz);
    const base = sessionsResponse();
    const response: SessionsResponse = { ...base, sessions: base.sessions.map((s) => ({ ...s, startTs: START })) };

    const markup = renderSeeded([[['sessions'], response]], createElement(Sessions, { onOpen: () => undefined }), NOW);

    expect(textOf(markup)).toContain(text);
  });
});

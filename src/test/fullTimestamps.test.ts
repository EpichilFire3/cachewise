import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatDayTime } from '../core/wording';
import type { SessionsResponse } from '../server/app';
import { Sessions } from '../ui/screens/Sessions';
import { textOf } from './liveFixtures';
import { renderSeeded } from './screens';
import { NOW, sessionsResponse } from './themeScreens';

// Spec ui-declutter Behaviour 4 (ticket #93), which supersedes ui-revision Behaviour 9: a clock time is 24-hour
// HH:MM, with a date "27 Dec 14:17", in the browser's time zone, and seconds appear only in a session page's
// technical columns. The browser's zone is set through TZ, as coldSinceDate.test.ts sets it.

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('formatDayTime', () => {
  const rows: { iso: string; tz: string; text: string }[] = [
    { iso: '2025-12-11T17:47:05.000Z', tz: 'UTC', text: '11 Dec 17:47' },
    { iso: '2025-12-11T00:05:07.000Z', tz: 'UTC', text: '11 Dec 00:05' },
    { iso: '2025-12-11T17:47:05.000Z', tz: 'Asia/Kolkata', text: '11 Dec 23:17' },
    { iso: '2025-12-11T02:00:09.000Z', tz: 'America/New_York', text: '10 Dec 21:00' },
  ];

  it.each(rows)('reads $iso in $tz as $text, its seconds left out', ({ iso, tz, text }) => {
    vi.stubEnv('TZ', tz);

    expect(formatDayTime(Date.parse(iso))).toBe(text);
  });
});

describe('Sessions table', () => {
  const START = Date.parse('2025-12-11T17:47:05.000Z');

  const rows: { tz: string; text: RegExp }[] = [
    { tz: 'UTC', text: /(?<!\d)11 dec 17:47(?!:?\d)/ },
    { tz: 'Asia/Kolkata', text: /(?<!\d)11 dec 23:17(?!:?\d)/ },
  ];

  it.each(rows)('shows the start of a session as day, month and time with no seconds in $tz', ({ tz, text }) => {
    vi.stubEnv('TZ', tz);
    const base = sessionsResponse();
    const response: SessionsResponse = { ...base, sessions: base.sessions.map((s) => ({ ...s, startTs: START })) };

    const markup = renderSeeded([[['sessions'], response]], createElement(Sessions, { onOpen: () => undefined }), NOW);

    expect(textOf(markup)).toMatch(text);
  });
});

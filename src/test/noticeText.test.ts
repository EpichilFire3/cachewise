import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildNotice, type Notice } from '../core/live';
import { noticeText } from '../core/wording';
import { showNotice } from '../ui/lib/notify';
import { humanPrompt, T0 } from './jsonl';
import { fakeNotification, liveReq, liveSession, WAKE_1H } from './liveFixtures';
import { MIN } from './replayFixtures';

// Ticket #28, Behaviour 17 and Failure 42: the words of a fired notify are the session's name by the title
// rule, the minutes left before cold and the wake cost now and after expiry, or "cold since <date and
// time>" once the cache is cold. $3 per million, 100,000 tokens, 1-hour window: $0.03 now, $0.60 after
// expiry. T0 is Sat 5 Dec 2026, 10:00 UTC.

beforeEach(() => {
  vi.stubEnv('TZ', 'UTC');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** The notice, fired at `at`, of a session titled Compaction study that ended its turn at T0; the clock is pinned to `at`. */
function titledNotice(at: number): Notice {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(at);
  const notice = buildNotice(liveSession([humanPrompt(T0 - MIN), liveReq('msg_1', T0, WAKE_1H, 'end_turn')]), at);
  if (notice === null) throw new Error('the fixture session gives no notice');
  return { ...notice, title: 'Compaction study' };
}

const wordsOf = (text: { title: string; body: string }): string => `${text.title} ${text.body}`;

describe('noticeText', () => {
  it('names the session by its title, not its project', () => {
    const words = wordsOf(noticeText(titledNotice(T0 + 10 * MIN)));

    expect({ title: words.includes('Compaction study'), project: words.includes('proj-a') }).toEqual({ title: true, project: false });
  });

  // 10 minutes after a 1-hour write, 50 minutes are left.
  it('gives the minutes left before cold and both wake costs', () => {
    const words = wordsOf(noticeText(titledNotice(T0 + 10 * MIN)));

    expect(['50', '$0.03', '$0.60'].filter((figure) => !words.includes(figure))).toEqual([]);
  });

  it('reads cold since with the date and time once the cache is cold', () => {
    const words = wordsOf(noticeText(titledNotice(T0 + 61 * MIN)));

    // Spec ui-declutter Behaviour 4 (ticket #93): a clock time with a date reads "27 Dec 14:17".
    expect(words.toLowerCase()).toMatch(/cold since 5 dec \d{2}:\d{2}(?!:?\d)/);
  });
});

describe('showNotice', () => {
  it("shows the session's title in the browser notification", () => {
    const shown = fakeNotification('granted');

    showNotice(titledNotice(T0 + 10 * MIN));

    expect(shown.map((s) => wordsOf(s).includes('Compaction study'))).toEqual([true]);
  });
});

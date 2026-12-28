import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildLiveCards, type LiveCard as Card } from '../core/live';
import type { SessionDetailResponse, SessionsResponse } from '../server/app';
import { LiveCard } from '../ui/components/LiveCard';
import { SessionDetail } from '../ui/screens/SessionDetail';
import { pad } from './cappedFixtures';
import { mount, type Page } from './detailsRig';
import { assistant, detailPath, getJson, HOUR, humanPrompt, loadFixture, oneSession, onlyId, removeTempDirs, SEC, T0, user } from './jsonl';
import { ctxAt, liveReq, liveSession, WAKE_1H } from './liveFixtures';
import { MIN } from './replayFixtures';

// ui-revision Behaviour 20 and Failure 33: long lists group before they cap.
// - Live card: working and warm subagent runs one per line; cold runs fold into one line "N subagent runs cold"
//   carrying the latest cold-since, which opens to the runs.
// - Away gaps: three or more consecutive wakeups in one away gap with one cause fold into one line
//   "<count> <cause>, <first>-<last>" (24-hour clock), which opens to the wakeups; fewer than three are not folded.
// A folded line opens through the shared "Show all N" control (ledger Ruling 1). Times are read in the zone UTC.
// T0 is Sat 5 Dec 2026, 10:00 UTC.

const pages: Page[] = [];

beforeEach(() => {
  vi.stubEnv('TZ', 'UTC');
});

afterEach(async () => {
  for (const page of pages.splice(0)) await page.unmount();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

// Live card. NOW is Mon 7 Dec 10:00, the day the session works on. The latest cold run went cold on Sun 6 Dec
// 15:30; the other 40 on Fri 4 Dec from 12:01. The latest is the 20th, so neither the first nor the last run
// carries it (ledger Ruling 4: cold-since is read by its day).
const NOW = T0 + 48 * HOUR;

type Run = Card['runs'][number];

function run(id: string, description: string, lastTs: number, expiresAt: number): Run {
  return { id, task: { description, agentType: null }, lastTs, expiresAt };
}

const WARM: Run[] = [run('warm-1', 'Warm alpha', NOW - 2 * MIN, NOW + 58 * MIN), run('warm-2', 'Warm beta', NOW - 3 * MIN, NOW + 57 * MIN)];

const LATEST = 20;
const SUNDAY_COLD = T0 + 29 * HOUR + 30 * MIN;
const FRIDAY_COLD = T0 - 22 * HOUR;

const COLD: Run[] = Array.from({ length: 41 }, (_, i) => {
  const k = i + 1;
  const expiresAt = k === LATEST ? SUNDAY_COLD : FRIDAY_COLD + k * MIN;
  return run(`cold-${k}`, `Cold c${pad(k, 2)}`, expiresAt - HOUR, expiresAt);
});

const COLD_NAMES = COLD.map((r) => r.task?.description.toLowerCase() ?? '');

/** The working session's card with the given runs. */
function cardWith(runs: Run[]): Card {
  const view = liveSession([humanPrompt(NOW - 10 * SEC), liveReq('msg_1', NOW - 5 * SEC, WAKE_1H, 'tool_use')]);
  const [card] = buildLiveCards([view], { [view.id]: NOW - 5 * SEC }, ctxAt(NOW));
  if (card === undefined) throw new Error('the fixture session is not live');
  return { ...card, runs };
}

async function cardPage(runs: Run[]): Promise<Page> {
  const page = await mount(createElement(LiveCard, { card: cardWith(runs) }), NOW);
  pages.push(page);
  return page;
}

describe('Live card subagent runs', () => {
  it('shows each warm run on its own line', async () => {
    const text = (await cardPage([...WARM, ...COLD])).text();

    expect({ alpha: text.includes('warm alpha'), beta: text.includes('warm beta') }).toEqual({ alpha: true, beta: true });
  });

  it('folds the 41 cold runs behind one line 41 subagent runs cold', async () => {
    const text = (await cardPage([...WARM, ...COLD])).text();

    expect({ line: text.includes('41 subagent runs cold'), runs: COLD_NAMES.filter((name) => text.includes(name)) }).toEqual({ line: true, runs: [] });
  });

  it('carries the latest cold-since on the folded line', async () => {
    const text = (await cardPage([...WARM, ...COLD])).text();

    // Spec ui-declutter Behaviour 4 (ticket #93): a time with a date reads "27 Dec 14:17"; the latest is Sunday 6 December 15:30.
    expect({ latest: /(?<!\d)6 dec 15:30(?!:?\d)/.test(text), earlier: /(?<!\d)4 dec\b/.test(text) }).toEqual({ latest: true, earlier: false });
  });

  it('shows all 41 cold runs after Show all 41 is pressed', async () => {
    const page = await cardPage([...WARM, ...COLD]);

    await page.press('show all 41');

    const text = page.text();
    expect(COLD_NAMES.filter((name) => text.includes(name))).toEqual(COLD_NAMES);
  });

  it('shows no cold line on a card whose runs are all warm', async () => {
    const text = (await cardPage(WARM)).text();

    expect(text).not.toContain('subagent runs cold');
  });
});

// Away gaps on the session page (ledger Ruling 7). The gap opens at 14:00 with an end-turn reply; each wakeup is
// a user entry 10 s before a reply on the minute, so wakeup k is at 14:0k (awayGaps.test.ts: a wakeup is the
// reply, its cause the user entry before it). A typed prompt at 14:30 closes the gap.
const GAP_START = T0 + 4 * HOUR;
const PAGE_NOW = T0 + 6 * HOUR;

type Entry = (at: number) => string;

const handBack: Entry = (at) => user({ at, content: 'result', origin: 'peer' });
const other: Entry = (at) => user({ at, content: 'continue', origin: 'auto-continuation' });

function awayGap(entries: Entry[]): string[] {
  return [
    humanPrompt(GAP_START - 10 * SEC),
    assistant({ id: 'msg_0', at: GAP_START, stop: 'end_turn' }),
    ...entries.flatMap((entry, i) => [
      entry(GAP_START + (i + 1) * MIN - 10 * SEC),
      assistant({ id: `msg_${i + 1}`, at: GAP_START + (i + 1) * MIN, stop: 'end_turn' }),
    ]),
    humanPrompt(GAP_START + 30 * MIN),
  ];
}

async function detailPage(lines: string[]): Promise<Page> {
  const loaded = await loadFixture(oneSession(...lines));
  const id = onlyId(loaded);
  const sessions = await getJson<SessionsResponse>(loaded.app, '/api/sessions');
  const detail = await getJson<SessionDetailResponse>(loaded.app, detailPath(id));
  const page = await mount(createElement(SessionDetail, { id }), PAGE_NOW, [
    [['sessions'], sessions],
    [['sessions', id], detail],
  ]);
  pages.push(page);
  return page;
}

function mentions(text: string, phrase: string): number {
  return text.split(phrase).length - 1;
}

/** A folded line's count at the start of a word: a wakeup's own time (14:05) does not match. */
const ANY_FOLD = /(?:^|\s)\d+ subagent hand-back/;

describe('away-gap wakeups', () => {
  const folds: { what: string; entries: Entry[]; line: RegExp }[] = [
    { what: '3 consecutive subagent hand-backs', entries: Array.from({ length: 3 }, () => handBack), line: /(?:^|\s)3 subagent hand-back\s*,\s*14:01\s*[-–]\s*14:03/ },
    { what: '12 consecutive subagent hand-backs', entries: Array.from({ length: 12 }, () => handBack), line: /(?:^|\s)12 subagent hand-back\s*,\s*14:01\s*[-–]\s*14:12/ },
  ];

  it.each(folds)('folds $what into one line', async ({ entries, line }) => {
    const page = await detailPage(awayGap(entries));

    expect(page.text()).toMatch(line);
  });

  const unfolded: { what: string; entries: Entry[] }[] = [
    { what: '2 consecutive subagent hand-backs', entries: [handBack, handBack] },
    { what: '2 hand-backs, another cause, then 2 hand-backs', entries: [handBack, handBack, other, handBack, handBack] },
  ];

  it.each(unfolded)('does not fold $what', async ({ entries }) => {
    const page = await detailPage(awayGap(entries));

    expect(page.text()).not.toMatch(ANY_FOLD);
  });

  // Ledger Ruling 6: the folded line may stay above the wakeups or give way to them, so opening adds at least 11 mentions.
  it('shows the 12 wakeups after Show all 12 is pressed', async () => {
    const page = await detailPage(awayGap(Array.from({ length: 12 }, () => handBack)));
    const before = mentions(page.text(), 'subagent hand-back');

    await page.press('show all 12');

    expect(mentions(page.text(), 'subagent hand-back')).toBeGreaterThanOrEqual(before + 11);
  });
});

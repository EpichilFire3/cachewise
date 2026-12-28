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
// - Live card (Behaviour 39, ticket #98): helper runs are a table with the columns Helper, Tokens and Cache (the time
//   left, or Cold), at most three rows with "Show all <n>" beyond that.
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

// Live card. NOW is Mon 7 Dec 10:00, the day the session works on. Two runs are warm, with 58 and 57 minutes left; the
// other 41 went cold on Fri 4 Dec from 12:01.
const NOW = T0 + 48 * HOUR;

type Run = Card['runs'][number];

function run(id: string, description: string, lastTs: number, expiresAt: number): Run {
  return { id, task: { description, agentType: null }, lastTs, expiresAt, tokens: 100_000 };
}

const WARM: Run[] = [run('warm-1', 'Warm alpha', NOW - 2 * MIN, NOW + 58 * MIN), run('warm-2', 'Warm beta', NOW - 3 * MIN, NOW + 57 * MIN)];

const FRIDAY_COLD = T0 - 22 * HOUR;

const COLD: Run[] = Array.from({ length: 41 }, (_, i) => {
  const k = i + 1;
  const expiresAt = FRIDAY_COLD + k * MIN;
  return run(`cold-${k}`, `Cold c${pad(k, 2)}`, expiresAt - HOUR, expiresAt);
});

const namesOf = (runs: Run[]): string[] => runs.map((r) => r.task?.description.toLowerCase() ?? '');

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

/** The text of the helper table: the only table on a working card (Behaviour 39: the first table has no rows while Working). */
function helperTable(page: Page): string {
  const tables = page.tables().map((table) => table.text);
  if (tables.length !== 1) throw new Error(`the working card has ${tables.length} tables, not one`);
  return tables[0] ?? '';
}

describe('Live card helper runs', () => {
  it('shows each warm run with the minutes it has left', async () => {
    const text = helperTable(await cardPage(WARM));

    // Behaviour 39 does not quote the form of the time left, so its minutes alone are read.
    expect({ alpha: /warm alpha.*(?<!\d)58(?!\d)/.test(text), beta: /warm beta.*(?<!\d)57(?!\d)/.test(text), cold: /\bcold\b/.test(text) }).toEqual({ alpha: true, beta: true, cold: false });
  });

  it('shows three of 43 runs, and Show all 43', async () => {
    const all = [...WARM, ...COLD];
    const text = (await cardPage(all)).text();

    expect({ rows: namesOf(all).filter((name) => text.includes(name)).length, more: text.includes('show all 43') }).toEqual({ rows: 3, more: true });
  });

  it('reads Cold, with no date, on a cold run', async () => {
    const text = helperTable(await cardPage(COLD.slice(0, 1)));

    expect({ cache: /cold c01.*\bcold$/.test(text), dated: /\bdec\b/.test(text) }).toEqual({ cache: true, dated: false });
  });

  it('shows all 43 runs after Show all 43 is pressed', async () => {
    const all = [...WARM, ...COLD];
    const page = await cardPage(all);

    await page.press('show all 43');

    const text = page.text();
    expect(namesOf(all).filter((name) => !text.includes(name))).toEqual([]);
  });

  it('shows three runs with no Show all', async () => {
    const three = COLD.slice(0, 3);
    const text = (await cardPage(three)).text();

    expect({ missing: namesOf(three).filter((name) => !text.includes(name)), more: text.includes('show all') }).toEqual({ missing: [], more: false });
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

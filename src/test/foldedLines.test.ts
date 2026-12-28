import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildLiveCards, type LiveCard as Card } from '../core/live';
import { LiveCard } from '../ui/components/LiveCard';
import { pad } from './cappedFixtures';
import { mount, type Page } from './detailsRig';
import { HOUR, humanPrompt, SEC, T0 } from './jsonl';
import { ctxAt, liveReq, liveSession, WAKE_1H } from './liveFixtures';
import { MIN } from './replayFixtures';

// ui-revision Behaviour 20 and Failure 33: long lists group before they cap.
// - Live card (Behaviour 39, ticket #98): helper runs are a table with the columns Helper, Tokens and Cache (the time
//   left, or Cold), at most three rows with "Show all <n>" beyond that.
// - The session page has no Away gaps panel to fold (spec ui-declutter-and-cache-actions Behaviour 52).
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

import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildLiveCards, type LiveCard as Card } from '../core/live';
import { LiveCard } from '../ui/components/LiveCard';
import { pad } from './cappedFixtures';
import { mount, type Page } from './detailsRig';
import { HOUR, humanPrompt, SEC, T0 } from './jsonl';
import { ctxAt, liveReq, liveSession, WAKE_1H } from './liveFixtures';
import { MIN } from './replayFixtures';

// ui-revision Behaviour 20 and Failure 33: long lists group before they cap. On a live card, working and warm
// subagent runs show one per line; cold runs fold into one line "N subagent runs cold" carrying the latest
// cold-since, which opens to the runs. The session page has no Away gaps panel to fold (spec
// ui-declutter-and-cache-actions Behaviour 52).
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

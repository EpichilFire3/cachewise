import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ContinueSession } from '../core/continue';
import { pad } from './cappedFixtures';
import { COLD, NOW, shownOrder, wakeOf } from './continueFixtures';
import { openContinue, type ContinuePage } from './continueRig';
import { restoreStorage } from './displayModeRig';
import { HOUR } from './jsonl';
import { MIN } from './replayFixtures';

// Ticket #75, spec e5-continue-screen Behaviour 6 (the sort control) and 7 (50 cards, then "Show all N"; sorting
// happens before the cut), on the mounted screen. Titles are read in lower case, as the page's text gives them.

const pages: ContinuePage[] = [];

afterEach(async () => {
  for (const page of pages.splice(0)) await page.close();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function open(sessions: ContinueSession[]): Promise<ContinuePage> {
  const page = await openContinue(sessions);
  pages.push(page);
  return page;
}

// Alpha is warm: $1.50 now, $30.00 once cold. Bravo and Charlie are cold: $6.00 and $1.25, and $0.30 and $0.06 had
// they been warm. Delta has the most tokens and no price. No two choices give the same order, and the server's is
// none of them.
const ALPHA: ContinueSession = { ...COLD, id: 's-a', title: 'Alpha', lastTs: NOW - 10 * MIN, expiresAt: NOW + 50 * MIN };
const BRAVO: ContinueSession = { ...COLD, id: 's-b', title: 'Bravo', lastTs: NOW - 5 * HOUR, expiresAt: NOW - 4 * HOUR, tokens: { input: 0, read: 100_000, write: 0 }, wake: wakeOf(100_000, 0.3, 6) };
const CHARLIE: ContinueSession = { ...COLD, id: 's-c', title: 'Charlie', lastTs: NOW - 7 * MIN, window: '5m', expiresAt: NOW - 2 * MIN, tokens: { input: 0, read: 20_000, write: 0 }, wake: wakeOf(20_000, 0.06, 1.25) };
const DELTA: ContinueSession = { ...COLD, id: 's-d', title: 'Delta', lastTs: NOW - 6 * MIN, window: '5m', expiresAt: NOW - MIN, tokens: { input: 0, read: 900_000, write: 0 }, wake: null };
const FOUR = [CHARLIE, BRAVO, DELTA, ALPHA];

const order = (page: ContinuePage): string[] => shownOrder(page.text(), ['alpha', 'bravo', 'charlie', 'delta']);

describe('sorting', () => {
  it('puts the newest last request first when Continue opens', async () => {
    const page = await open(FOUR);

    expect(order(page)).toEqual(['delta', 'charlie', 'alpha', 'bravo']);
  });

  const choices: { label: string; expected: string[] }[] = [
    { label: 'Re-read cost', expected: ['bravo', 'alpha', 'charlie', 'delta'] },
    { label: 'Context size', expected: ['delta', 'alpha', 'bravo', 'charlie'] },
  ];

  it.each(choices)('orders the cards by $label', async ({ label, expected }) => {
    const page = await open(FOUR);

    await page.sortBy(label);

    expect(order(page)).toEqual(expected);
  });

  it('goes back to Most recent after leaving the screen', async () => {
    const page = await open(FOUR);
    await page.sortBy('Context size');
    const sorted = order(page);

    await page.leaveAndReturn();

    expect({ sorted, after: order(page) }).toEqual({ sorted: ['delta', 'alpha', 'bravo', 'charlie'], after: ['delta', 'charlie', 'alpha', 'bravo'] });
  });
});

/** "Session 01" to "Session n": each left a minute before the one before it (all under 48 hours, so none is stale), with more tokens than it. */
function many(count: number): ContinueSession[] {
  return Array.from({ length: count }, (_, i) => {
    const k = i + 1;
    const lastTs = NOW - 2 * HOUR - k * MIN;
    return { ...COLD, id: `s-${k}`, title: `Session ${pad(k, 2)}`, lastTs, expiresAt: lastTs + HOUR, tokens: { input: 0, read: k * 10_000, write: 0 }, wake: wakeOf(k * 10_000, k * 0.03, k * 0.6) };
  });
}

const TITLES = many(51).map((_, i) => `session ${pad(i + 1, 2)}`);
const hidden = (page: ContinuePage): string[] => {
  const text = page.text();
  return TITLES.filter((title) => !text.includes(title));
};

describe('the cap', () => {
  it('shows 50 cards and Show all 51 for 51 sessions', async () => {
    const page = await open(many(51));

    expect({ hidden: hidden(page), control: page.text().includes('show all 51') }).toEqual({ hidden: ['session 51'], control: true });
  });

  it('shows no Show all control for 50 sessions', async () => {
    const page = await open(many(50));

    expect({ hidden: hidden(page), control: page.text().includes('show all') }).toEqual({ hidden: ['session 51'], control: false });
  });

  it('shows all 51 cards after Show all 51 is pressed', async () => {
    const page = await open(many(51));

    await page.press('show all 51');

    expect(hidden(page)).toEqual([]);
  });

  it('leaves out the last card of the new order after the sort changes', async () => {
    const page = await open(many(51));

    await page.sortBy('Context size');

    expect(hidden(page)).toEqual(['session 01']);
  });
});

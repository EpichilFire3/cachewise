import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ContinueSession } from '../core/continue';
import type { LiveCard } from '../core/live';
import { cardsIn, COLD, ID, NOW } from './continueFixtures';
import { openContinue, type ContinuePage, type FirstAnswer } from './continueRig';
import { restoreStorage } from './displayModeRig';
import { HOUR } from './jsonl';
import { MIN } from './replayFixtures';
import { live } from './shellFixtures';
import { said } from './statementText';

// Ticket #75, spec e5-continue-screen Behaviour 30 and Data flow, A session moves while Continue is open: the live
// state shows a last request the browser has not seen, and it fetches the cards again, once for that change. A live
// update that brings no new last request causes no fetch. The stream and the server are fakes (continueRig.ts).

const pages: ContinuePage[] = [];

afterEach(async () => {
  for (const page of pages.splice(0)) await page.close();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function open(sessions: ContinueSession[], first: FirstAnswer = 'sessions'): Promise<ContinuePage> {
  const page = await openContinue(sessions, 'regular', first);
  pages.push(page);
  return page;
}

/** The live state's card of the session, its last request at `lastTs`. */
const liveAt = (lastTs: number, id = ID, title = 'Lens study'): LiveCard => ({ ...live(id, title), lastTs, expiresAt: lastTs + HOUR });

/** The session after a new request at NOW. */
const MOVED: ContinueSession = { ...COLD, lastTs: NOW, expiresAt: NOW + HOUR };

/** Spec L1 Behaviour 47: the large figure of a Warm card, "Reuses <T> tokens". */
const isWarm = (page: ContinuePage): boolean => said(page.markup()).includes('reuses 500k tokens');

describe('a live update', () => {
  it('brings a new last request to the card with one fetch', async () => {
    const page = await open([COLD]);
    await page.push([liveAt(COLD.lastTs)]);
    const before = { warm: isWarm(page), asked: page.asked() };
    page.serve([MOVED]);

    await page.push([liveAt(NOW)]);

    expect({ before: before.warm, after: isWarm(page), fetches: page.asked() - before.asked }).toEqual({ before: false, after: true, fetches: 1 });
  });

  it('brings a request made between the load and the first snapshot', async () => {
    const page = await open([COLD]);
    page.serve([MOVED]);

    await page.push([liveAt(NOW)]);

    expect(isWarm(page)).toBe(true);
  });

  it('brings the card of a session that was not in the list', async () => {
    const page = await open([COLD]);
    await page.push([liveAt(COLD.lastTs)]);
    page.serve([COLD, { ...MOVED, id: 'sess-new', title: 'Prism study' }]);

    await page.push([liveAt(COLD.lastTs), liveAt(NOW, 'sess-new', 'Prism study')]);

    expect({ cards: cardsIn(page.markup()).length, named: page.text().includes('prism study') }).toEqual({ cards: 2, named: true });
  });

  const quiet: { name: string; earlier: LiveCard[][]; update: LiveCard[] }[] = [
    { name: 'it is the first and shows the last request already loaded', earlier: [], update: [liveAt(COLD.lastTs)] },
    { name: 'it repeats a last request already fetched for', earlier: [[liveAt(COLD.lastTs)], [liveAt(NOW)]], update: [liveAt(NOW)] },
    { name: 'it shows no live session', earlier: [[liveAt(COLD.lastTs)]], update: [] },
  ];

  it.each(quiet)('causes no fetch when $name', async ({ earlier, update }) => {
    const page = await open([COLD]);
    page.serve([MOVED]);
    for (const cards of earlier) await page.push(cards);
    const before = page.asked();

    await page.push(update);

    expect({ loaded: before > 0, fetches: page.asked() - before }).toEqual({ loaded: true, fetches: 0 });
  });
});

/** What the screen shows: its cards, the no-logs text (Failure 33) and the load failure. */
const shown = (page: ContinuePage): { cards: number; noLogs: boolean; failed: boolean } => ({
  cards: cardsIn(page.markup()).length,
  noLogs: page.text().includes('no logs were found'),
  failed: /\srole="alert"/.test(page.markup()),
});

describe('a live update with no list loaded', () => {
  const starts: { name: string; first: FirstAnswer; before: ReturnType<typeof shown> }[] = [
    { name: 'no logs were found', first: 'noLogs', before: { cards: 0, noLogs: true, failed: false } },
    { name: 'the first load failed', first: 'error', before: { cards: 0, noLogs: false, failed: true } },
  ];

  it.each(starts)('brings the card of a new last request after $name', async ({ first, before }) => {
    const page = await open([], first);
    const opened = shown(page);
    page.serve([MOVED]);

    await page.push([liveAt(MOVED.lastTs)]);

    expect({ opened, now: shown(page), named: page.text().includes('lens study') }).toEqual({
      opened: before,
      now: { cards: 1, noLogs: false, failed: false },
      named: true,
    });
  });

  it.each(starts)('causes no further fetch when it repeats a last request after $name', async ({ first }) => {
    const page = await open([], first);
    const loaded = page.asked();
    await page.push([liveAt(NOW)]);
    const fetched = page.asked();

    await page.push([liveAt(NOW)]);

    expect({ onNew: fetched - loaded, onRepeat: page.asked() - fetched }).toEqual({ onNew: 1, onRepeat: 0 });
  });
});

describe('the window', () => {
  it('fetches the list again when it regains focus', async () => {
    const page = await open([COLD]);
    await page.pass(MIN);
    const before = page.asked();

    await page.refocus();

    expect(page.asked() - before).toBe(1);
  });
});

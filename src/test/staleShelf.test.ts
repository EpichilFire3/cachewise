import { afterEach, describe, expect, it, vi } from 'vitest';
import { isStaleAt, type ContinueSession } from '../core/continue';
import { NOW, withClass } from './continueFixtures';
import { norm } from './detailsRig';
import { restoreStorage } from './displayModeRig';
import { elementsIn, FakeElement } from './fakePage';
import { HOUR, SEC } from './jsonl';
import {
  besideButton,
  buttonsNamed,
  cardNamed,
  focused,
  focusOn,
  focusOnMenu,
  labelOf,
  left,
  openMarked,
  outline,
  pressButton,
  pressNamed,
  type MarkedPage,
} from './marksRig';
import { said } from './statementText';

// Ticket #76, the Stale shelf: spec e5-continue-screen Behaviour 4 (the panel's count and its button), 22 to 25,
// 20 (an undo line counts toward no cap) and Failure 34 (what stands in an empty list's place). "Old k" was left
// 48 + k hours ago, so Old 1 is the newest on the shelf.

const pages: MarkedPage[] = [];

afterEach(async () => {
  for (const page of pages.splice(0)) await page.close();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function open(...sessions: ContinueSession[]): Promise<MarkedPage> {
  const page = await openMarked(sessions);
  pages.push(page);
  return page;
}

const RECENT = left('Recent', 2 * HOUR);
const old = (count: number): ContinueSession[] => Array.from({ length: count }, (_, i) => left(`Old ${i + 1}`, (49 + i) * HOUR));

const DROP_ALL = /^drop all\b/;
const UNDO = /^undo\b/;
const labels = (page: MarkedPage, label: RegExp): string[] => buttonsNamed(page.root, label).map(labelOf);

describe('isStaleAt', () => {
  const rows: { name: string; session: Pick<ContinueSession, 'lastTs' | 'marks'>; stale: boolean }[] = [
    { name: 'a millisecond under 48 hours ago', session: { lastTs: NOW - 48 * HOUR + 1 }, stale: false },
    { name: '48 hours ago', session: { lastTs: NOW - 48 * HOUR }, stale: true },
    { name: '72 hours ago', session: { lastTs: NOW - 72 * HOUR }, stale: true },
    { name: '72 hours ago and pinned', session: { lastTs: NOW - 72 * HOUR, marks: { pinned: true } }, stale: false },
    { name: '72 hours ago and named', session: { lastTs: NOW - 72 * HOUR, marks: { name: 'Dawn optics' } }, stale: true },
  ];

  it.each(rows)('is $stale for a session left $name', ({ session, stale }) => {
    expect(isStaleAt(session, NOW)).toBe(stale);
  });
});

describe('the shelf', () => {
  it('asks Keep or drop? on a shelf card alone', async () => {
    const page = await open(RECENT, ...old(1));

    const read = (name: string): object => {
      const card = cardNamed(page.root, name);
      return { asks: norm(card.textContent).includes('keep or drop?'), keep: buttonsNamed(card, /^keep\b/).length, pin: buttonsNamed(card, /^pin\b/).length };
    };
    expect({ shown: outline(page.root), recent: read('recent'), old: read('old 1') }).toEqual({
      shown: ['recent', 'stale', 'old 1'],
      recent: { asks: false, keep: 0, pin: 1 },
      old: { asks: true, keep: 1, pin: 0 },
    });
  });

  it('moves a card to the shelf when it reaches 48 hours, with no request', async () => {
    const page = await open(RECENT, left('Turning', 48 * HOUR - 30 * SEC));
    const before = { shown: outline(page.root), asked: page.server.asked };

    await page.pass(32 * SEC);

    expect({ before: before.shown, after: outline(page.root), fetches: page.server.asked - before.asked }).toEqual({
      before: ['recent', 'turning'],
      after: ['recent', 'stale', 'turning'],
      fetches: 0,
    });
  });

  // Ticket #94, spec L1 Behaviour 13: "Secondary actions sit in an overflow menu", so Unpin is in the card's menu.
  it('pins a kept card and moves it to the list with the focus on the menu that holds Unpin', async () => {
    const page = await open(RECENT, ...old(2));

    await pressNamed(page, cardNamed(page.root, 'old 2'), /^keep\b/);

    expect({ shown: outline(page.root), kept: page.server.kept('s-old-2'), focus: focusOnMenu(page.root) }).toEqual({
      shown: ['old 2', 'recent', 'stale', 'old 1'],
      kept: { pinned: true },
      focus: { offers: expect.arrayContaining([expect.stringMatching(/^unpin\b/)]) as unknown, card: 'old 2', inSight: true },
    });
  });

  it('sorts the shelf by the chosen sort', async () => {
    const sized = [100_000, 300_000, 200_000].map((read, i) => left(`Old ${i + 1}`, (49 + i) * HOUR, { tokens: { input: 0, read, write: 0 } }));
    const page = await open(...sized);
    const recent = outline(page.root);

    await page.sortBy('Context size');

    expect({ recent, context: outline(page.root) }).toEqual({ recent: ['stale', 'old 1', 'old 2', 'old 3'], context: ['stale', 'old 2', 'old 3', 'old 1'] });
  });

  const caps: { count: number; shown: number; control: string[] }[] = [
    { count: 5, shown: 5, control: [] },
    { count: 6, shown: 5, control: ['show all 6'] },
    { count: 7, shown: 5, control: ['show all 7'] },
  ];

  it.each(caps)('shows $shown of $count stale cards', async ({ count, shown, control }) => {
    const page = await open(...old(count));

    expect({ cards: outline(page.root).slice(1).length, control: labels(page, /^show all\b/) }).toEqual({ cards: shown, control });
  });

  it('shows the rest after Show all is pressed', async () => {
    const page = await open(...old(7));

    await pressNamed(page, page.root, /^show all 7\b/);

    expect(outline(page.root)).toEqual(['stale', 'old 1', 'old 2', 'old 3', 'old 4', 'old 5', 'old 6', 'old 7']);
  });

  it('counts no undo line toward the five', async () => {
    const page = await open(...old(6));

    await pressNamed(page, cardNamed(page.root, 'old 1'), /^drop\b/);

    expect({ shown: outline(page.root), showAll: labels(page, /^show all\b/), dropAll: labels(page, DROP_ALL) }).toEqual({
      shown: ['stale', 'dropped old 1.', 'old 2', 'old 3', 'old 4', 'old 5', 'old 6'],
      showAll: [],
      dropAll: ['drop all 5'],
    });
  });
});

describe('Drop all', () => {
  it('drops every stale session in one request', async () => {
    const page = await open(RECENT, ...old(7));

    await pressNamed(page, page.root, /^drop all 7\b/);

    expect({ changes: page.server.changes.map(({ ids, change }) => ({ ids: [...ids].sort(), change })), shown: outline(page.root), focus: focusOn(page.root) }).toEqual({
      changes: [{ ids: ['s-old-1', 's-old-2', 's-old-3', 's-old-4', 's-old-5', 's-old-6', 's-old-7'], change: { dropped: true } }],
      shown: ['recent', 'stale', 'dropped 7 sessions.'],
      focus: { button: expect.stringMatching(UNDO) as unknown, card: null, inSight: true },
    });
  });

  it('restores only what Drop all dropped on its Undo', async () => {
    const page = await open(...old(7));
    await pressNamed(page, cardNamed(page.root, 'old 2'), /^drop\b/);
    await pressNamed(page, page.root, /^drop all 6\b/);
    const lines = outline(page.root).sort();
    const undo = buttonsNamed(page.root, UNDO).find((button) => besideButton(button, /dropped [^.]*\./).includes('dropped 6 sessions.'));
    if (undo === undefined) throw new Error('no Undo stands beside "Dropped 6 sessions."');

    await pressButton(page, undo);

    const dropped = old(7).filter(({ id }) => page.server.kept(id).droppedAt !== undefined);
    expect({ lines, dropped: dropped.map((s) => s.title), left: outline(page.root).filter((item) => item.startsWith('dropped')), focus: focusOn(page.root) }).toEqual({
      lines: ['dropped 6 sessions.', 'dropped old 2.', 'stale'],
      dropped: ['Old 2'],
      left: ['dropped old 2.'],
      focus: { button: 'drop all 6', card: null, inSight: true },
    });
  });

  it('shows a session that turns stale later below the undo line', async () => {
    const page = await open(...old(2), left('Turning', 48 * HOUR - 30 * SEC));
    await pressNamed(page, page.root, /^drop all 2\b/);
    const before = outline(page.root);

    await page.pass(32 * SEC);

    expect({ before, after: outline(page.root) }).toEqual({ before: ['turning', 'stale', 'dropped 2 sessions.'], after: ['stale', 'dropped 2 sessions.', 'turning'] });
  });

  it('offers no Drop all while the shelf holds no card', async () => {
    const page = await open(RECENT, ...old(2));
    const before = labels(page, DROP_ALL);

    await pressNamed(page, page.root, DROP_ALL);

    expect({ before, after: labels(page, DROP_ALL) }).toEqual({ before: ['drop all 2'], after: [] });
  });
});

describe('the first panel', () => {
  it('counts the list and the shelf apart in the first panel', async () => {
    const page = await open(RECENT, left('Other', 3 * HOUR), ...old(7));

    const numbers: string[] = said(withClass(page.markup(), 'panel')[0] ?? '').match(/\b\d+\b/g) ?? [];
    expect({ list: numbers.includes('2'), shelf: numbers.includes('7'), together: numbers.includes('9') }).toEqual({ list: true, shelf: true, together: false });
  });

  it('moves the view and the focus to the shelf', async () => {
    const page = await open(RECENT, ...old(1));
    const panel = elementsIn(page.root).find((e) => (e.getAttribute('class') ?? '').split(/\s+/).includes('panel'));
    if (panel === undefined) throw new Error('the screen has no panel');

    await pressNamed(page, panel, /\b(?:stale|shelf)\b/);

    const at = focused(page.root);
    expect({ text: norm(at.textContent), canFocus: at instanceof FakeElement && at.hasAttribute('tabindex'), inSight: focusOn(page.root).inSight }).toEqual({
      text: expect.stringMatching(/^stale\b/) as unknown,
      canFocus: true,
      inSight: true,
    });
  });
});

/** Whether some part of the screen, the first panel apart, says sessions are dropped and links to All sessions. */
const saysAllDropped = (page: MarkedPage): boolean =>
  elementsIn(page.root).some((e) => {
    const inside = elementsIn(e);
    return /\bdropped\b/.test(norm(e.textContent)) && inside.some((x) => x.nodeName === 'A' && x.getAttribute('href') === '#/sessions') && !inside.some((x) => x.nodeName === 'SELECT');
  });

const saysNothingRecent = (page: MarkedPage): boolean => page.text().includes('nothing recent');

describe('an empty list', () => {
  it('says there is nothing recent when every session is stale', async () => {
    const page = await open(...old(1));

    expect({ shown: outline(page.root), nothingRecent: saysNothingRecent(page), allDropped: saysAllDropped(page) }).toEqual({
      shown: ['stale', 'old 1'],
      nothingRecent: true,
      allDropped: false,
    });
  });

  it('says every session is dropped and links to All sessions', async () => {
    const page = await open({ ...RECENT, marks: { droppedAt: NOW - HOUR } });

    expect({ shown: outline(page.root), allDropped: saysAllDropped(page), nothingRecent: saysNothingRecent(page) }).toEqual({ shown: [], allDropped: true, nothingRecent: false });
  });

  const messages: { name: string; sessions: ContinueSession[]; says: (page: MarkedPage) => boolean; shown: string[] }[] = [
    { name: 'nothing is recent', sessions: [RECENT, ...old(1)], says: saysNothingRecent, shown: ['dropped recent.', 'stale', 'old 1'] },
    { name: 'every session is dropped', sessions: [RECENT], says: saysAllDropped, shown: ['dropped recent.'] },
  ];

  it.each(messages)('keeps the undo line beside the message that $name', async ({ sessions, says, shown }) => {
    const page = await open(...sessions);

    await pressNamed(page, cardNamed(page.root, 'recent'), /^drop\b/);

    expect({ shown: outline(page.root), says: says(page) }).toEqual({ shown, says: true });
  });

  it('mentions no shelf when nothing is stale', async () => {
    const page = await open(RECENT);

    expect({ shown: outline(page.root), mentions: page.text().match(/\b(?:stale|shelf)\b/g) ?? [] }).toEqual({ shown: ['recent'], mentions: [] });
  });
});

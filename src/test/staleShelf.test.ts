import { afterEach, describe, expect, it, vi } from 'vitest';
import { isStaleAt, type ContinueSession } from '../core/continue';
import { NOW } from './continueFixtures';
import { restoreStorage } from './displayModeRig';
import { HOUR, SEC } from './jsonl';
import { buttonsNamed, cardNamed, chipCounts, focusOnMenu, left, openMarked, outline, pressNamed, toggleChip, type MarkedPage } from './marksRig';

// The chips that took the place of the Stale shelf of ticket #76: spec L1 Behaviour 46 ("Warm <n>", "Cold <n>",
// "Idle <n>" and "Archived <n>"; Idle is "idle for 2 days or more and not pinned"; Idle and Archived are off when Pick
// up opens) and 48 (archived sessions are listed under the Archived chip, each with Restore). "Old k" was left 48 + k
// hours ago, so Old 1 is the newest idle session.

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

describe('the Idle chip', () => {
  it('shows an idle card only once it is turned on', async () => {
    const page = await open(RECENT, ...old(1));
    const before = outline(page.root);

    await toggleChip(page, 'idle');

    expect({ before, after: outline(page.root) }).toEqual({ before: ['recent'], after: ['recent', 'old 1'] });
  });

  it('takes a card out of the list when it reaches 48 hours, with no request', async () => {
    const page = await open(RECENT, left('Turning', 48 * HOUR - 30 * SEC));
    const before = { shown: outline(page.root), idle: chipCounts(page.root).idle };
    const asked = page.server.asked;

    await page.pass(32 * SEC);

    expect({ before, after: { shown: outline(page.root), idle: chipCounts(page.root).idle }, fetches: page.server.asked - asked }).toEqual({
      before: { shown: ['recent', 'turning'], idle: 0 },
      after: { shown: ['recent'], idle: 1 },
      fetches: 0,
    });
  });

  // Ticket #94, spec L1 Behaviour 13: "Secondary actions sit in an overflow menu", so Unpin is in the card's menu.
  it('loses an idle card that is pinned, which goes first with the focus on the menu that holds Unpin', async () => {
    const page = await open(RECENT, ...old(2));
    await toggleChip(page, 'idle');

    await pressNamed(page, cardNamed(page.root, 'old 2'), /^pin\b/);

    expect({ shown: outline(page.root), idle: chipCounts(page.root).idle, kept: page.server.kept('s-old-2'), focus: focusOnMenu(page.root) }).toEqual({
      shown: ['old 2', 'recent', 'old 1'],
      idle: 1,
      kept: { pinned: true },
      focus: { offers: expect.arrayContaining([expect.stringMatching(/^unpin\b/)]) as unknown, card: 'old 2', inSight: true },
    });
  });

  it('shows its cards by the chosen sort', async () => {
    const sized = [100_000, 300_000, 200_000].map((read, i) => left(`Old ${i + 1}`, (49 + i) * HOUR, { tokens: { input: 0, read, write: 0 } }));
    const page = await open(...sized);
    await toggleChip(page, 'idle');
    const recent = outline(page.root);

    await page.sortBy('Context size');

    expect({ recent, context: outline(page.root) }).toEqual({ recent: ['old 1', 'old 2', 'old 3'], context: ['old 2', 'old 3', 'old 1'] });
  });
});

describe('the counts on the chips', () => {
  // Both recent sessions were left past the end of their 1-hour window, so they are cold.
  it('counts the cold and the idle sessions apart', async () => {
    const page = await open(RECENT, left('Other', 3 * HOUR), ...old(7));

    expect(chipCounts(page.root)).toEqual({ warm: 0, cold: 2, idle: 7, archived: 0 });
  });
});

describe('the Archived chip', () => {
  it('shows an archived session only once it is turned on, with Restore', async () => {
    const page = await open({ ...RECENT, marks: { droppedAt: NOW - HOUR } });
    const before = { shown: outline(page.root), archived: chipCounts(page.root).archived };

    await toggleChip(page, 'archived');

    expect({ before, after: outline(page.root), restore: buttonsNamed(cardNamed(page.root, 'recent'), /^restore\b/).length }).toEqual({
      before: { shown: [], archived: 1 },
      after: ['recent'],
      restore: 1,
    });
  });
});

describe('a list with no card left', () => {
  const rows: { name: string; sessions: ContinueSession[]; idle: number }[] = [
    { name: 'the rest are idle', sessions: [RECENT, ...old(1)], idle: 1 },
    { name: 'every session is archived', sessions: [RECENT], idle: 0 },
  ];

  it.each(rows)('keeps the undo line when $name', async ({ sessions, idle }) => {
    const page = await open(...sessions);

    await pressNamed(page, cardNamed(page.root, 'recent'), /^archive\b/);

    expect({ shown: outline(page.root), counts: chipCounts(page.root) }).toEqual({ shown: ['archived.'], counts: { warm: 0, cold: 0, idle, archived: 1 } });
  });

  it('mentions no shelf when nothing is stale', async () => {
    const page = await open(RECENT);

    expect({ shown: outline(page.root), mentions: page.text().match(/\b(?:stale|shelf)\b/g) ?? [] }).toEqual({ shown: ['recent'], mentions: [] });
  });
});

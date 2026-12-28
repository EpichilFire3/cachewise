import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { chipOf, type Chip, type ContinueSession } from '../core/continue';
import { ContinueScreen } from '../ui/screens/ContinueScreen';
import { isOn } from './clientRig';
import { cardIn, COLD, NOW, responseOf, WARM } from './continueFixtures';
import { restoreStorage } from './displayModeRig';
import { HOUR } from './jsonl';
import { buttonsNamed, cardNamed, chipCounts, labelOf, left, openMarked, outline, pressNamed, toggleChip, type ChipWord, type MarkedPage } from './marksRig';
import { MIN } from './replayFixtures';
import { renderSeeded } from './screens';
import { liveResponse } from './shellFixtures';
import { said } from './statementText';

// The filter chips of Pick up and the way through Archive and back: spec L1 Behaviour 46 and 48. The chip a session
// moves to while the screen is open is in staleShelf.test.ts, the undo line in continueMarks.test.ts.

const pages: MarkedPage[] = [];

afterEach(async () => {
  for (const page of pages.splice(0)) await page.close();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function open(sessions: ContinueSession[]): Promise<MarkedPage> {
  const page = await openMarked(sessions);
  pages.push(page);
  return page;
}

/** The example of Behaviour 46: 1 Warm, 3 Cold, 4 Idle and 0 Archived sessions. */
const EXAMPLE: ContinueSession[] = [
  left('Warm 01', 10 * MIN),
  left('Cold 01', 2 * HOUR),
  left('Cold 02', 3 * HOUR),
  left('Cold 03', 4 * HOUR),
  left('Idle 01', 49 * HOUR),
  left('Idle 02', 50 * HOUR),
  left('Idle 03', 51 * HOUR),
  left('Idle 04', 52 * HOUR),
];

describe('the chips when Pick up opens', () => {
  it('read their counts, with Warm and Cold on and their four cards listed', async () => {
    const page = await open(EXAMPLE);

    const chips = buttonsNamed(page.root, /^(?:warm|cold|idle|archived)\s*\d+$/).map((chip) => ({ reads: labelOf(chip).replace(/\s*(\d+)$/, ' $1'), on: isOn(chip) }));
    expect({ chips, cards: outline(page.root) }).toEqual({
      chips: [
        { reads: 'warm 1', on: true },
        { reads: 'cold 3', on: true },
        { reads: 'idle 4', on: false },
        { reads: 'archived 0', on: false },
      ],
      cards: ['warm 01', 'cold 01', 'cold 02', 'cold 03'],
    });
  });

  // "and no sentence restates those counts": above the cards, the chips' own numbers are the only ones.
  it('say each count once', () => {
    const markup = renderSeeded(
      [
        [['live'], liveResponse([])],
        [['continue'], responseOf(EXAMPLE)],
      ],
      createElement(ContinueScreen, { tab: 'continue' }),
      NOW,
    );

    expect(said(markup.slice(0, markup.indexOf(cardIn(markup)))).match(/\d+/g)).toEqual(['1', '3', '4', '0']);
  });

  const toggles: { chip: ChipWord; cards: string[] }[] = [
    { chip: 'warm', cards: ['cold 01', 'cold 02', 'cold 03'] },
    { chip: 'cold', cards: ['warm 01'] },
  ];

  it.each(toggles)('leave out the $chip sessions once $chip is turned off', async ({ chip, cards }) => {
    const page = await open(EXAMPLE);

    await toggleChip(page, chip);

    expect(outline(page.root)).toEqual(cards);
  });
});

describe('the chip a session is counted under', () => {
  const at = (ms: number, marks?: ContinueSession['marks']): ContinueSession => ({ ...COLD, lastTs: NOW - ms, expiresAt: NOW - ms + HOUR, ...(marks === undefined ? {} : { marks }) });
  const DROPPED = { droppedAt: NOW - MIN };
  const rows: { name: string; session: ContinueSession; working: boolean; chip: Chip }[] = [
    { name: 'archived and warm', session: { ...WARM, marks: DROPPED }, working: false, chip: 'archived' },
    { name: 'archived and working', session: { ...WARM, marks: DROPPED }, working: true, chip: 'archived' },
    { name: 'archived and idle for 3 days', session: at(72 * HOUR, DROPPED), working: false, chip: 'archived' },
    { name: 'idle for 2 days', session: at(48 * HOUR), working: false, chip: 'idle' },
    { name: 'a millisecond short of 2 days', session: at(48 * HOUR - 1), working: false, chip: 'cold' },
    { name: 'idle for 3 days and pinned', session: at(72 * HOUR, { pinned: true }), working: false, chip: 'cold' },
    { name: 'warm', session: WARM, working: false, chip: 'warm' },
    { name: 'working past the end of its window', session: at(2 * HOUR), working: true, chip: 'warm' },
    { name: 'past the end of its window', session: at(2 * HOUR), working: false, chip: 'cold' },
  ];

  it.each(rows)('is $chip for a session that is $name', ({ session, working, chip }) => {
    expect(chipOf(session, NOW, working)).toBe(chip);
  });
});

describe('archiving a Cold session', () => {
  const TWO = [left('Alpha', 2 * HOUR), left('Bravo', 3 * HOUR)];

  /** Bravo archived from its menu, then the Archived chip turned on. */
  async function archived(): Promise<MarkedPage> {
    const page = await open(TWO);
    await pressNamed(page, cardNamed(page.root, 'bravo'), /^archive\b/);
    await toggleChip(page, 'archived');
    return page;
  }

  it('raises the Archived count by one and lists it there with Restore', async () => {
    const page = await archived();

    expect({ counts: chipCounts(page.root), restore: buttonsNamed(cardNamed(page.root, 'bravo'), /^restore\b/).length }).toEqual({ counts: { warm: 0, cold: 1, idle: 0, archived: 1 }, restore: 1 });
  });

  it('is undone by Restore, which counts it under Cold again', async () => {
    const page = await archived();

    await pressNamed(page, cardNamed(page.root, 'bravo'), /^restore\b/);

    expect({ counts: chipCounts(page.root), kept: page.server.kept('s-bravo') }).toEqual({ counts: { warm: 0, cold: 2, idle: 0, archived: 0 }, kept: {} });
  });
});

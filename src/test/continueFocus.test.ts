import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ContinueSession } from '../core/continue';
import { norm } from './detailsRig';
import { restoreStorage } from './displayModeRig';
import { HOUR } from './jsonl';
import { cardNamed, focused, left, openMarked, outline, pressNamed, type MarkedPage } from './marksRig';

// Spec ui-declutter-and-cache-actions Addendum 1, Behaviour 91: where the keyboard focus goes when the card that leaves
// Pick up's list was its last, or its only one. With a card after it, it is in continueMarks.test.ts. An old session
// that is not pinned is Idle, a chip that is off at first (Behaviour 46), so Unpin takes its card off the list. Names are
// lower case.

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

const press = (page: MarkedPage, card: string, action: RegExp): Promise<void> => pressNamed(page, cardNamed(page.root, card), action);

const oldPinned = (title: string, days: number): ContinueSession => left(title, days * 24 * HOUR, { marks: { pinned: true } });

describe('the focus after the last card of the list goes', () => {
  const rows: { act: string; sessions: ContinueSession[]; go: (page: MarkedPage) => Promise<void>; shown: string[]; before: string }[] = [
    {
      act: 'Archive',
      sessions: [left('Alpha', 2 * HOUR), left('Bravo', 3 * HOUR), left('Charlie', 4 * HOUR)],
      go: (page) => press(page, 'charlie', /^archive\b/),
      shown: ['alpha', 'bravo', 'archived.'],
      before: 'bravo',
    },
    {
      act: 'Archive, with only an undo line after it',
      sessions: [left('Alpha', 2 * HOUR), left('Bravo', 3 * HOUR), left('Charlie', 4 * HOUR)],
      go: async (page) => {
        await press(page, 'charlie', /^archive\b/);
        await press(page, 'bravo', /^archive\b/);
      },
      shown: ['alpha', 'archived.', 'archived.'],
      before: 'alpha',
    },
    {
      act: 'Unpin',
      sessions: [oldPinned('Alpha', 3), oldPinned('Bravo', 4)],
      go: (page) => press(page, 'bravo', /^unpin\b/),
      shown: ['alpha'],
      before: 'alpha',
    },
  ];

  it.each(rows)('is on the name of the card before it: $act', async ({ sessions, go, shown, before }) => {
    const page = await open(sessions);

    await go(page);

    const at = focused(page.root);
    expect({ shown: outline(page.root), focus: norm(at.textContent), onCard: cardNamed(page.root, before).contains(at) }).toEqual({ shown, focus: before, onCard: true });
  });
});

describe('the focus after the only card goes', () => {
  const rows: { act: string; session: ContinueSession; action: RegExp; shown: string[] }[] = [
    { act: 'Archive', session: left('Alpha', 2 * HOUR), action: /^archive\b/, shown: ['archived.'] },
    { act: 'Unpin', session: oldPinned('Alpha', 3), action: /^unpin\b/, shown: [] },
  ];

  // Behaviour 46 gives the chips in the order Warm, Cold, Idle, Archived.
  it.each(rows)('is on the first filter chip: $act', async ({ session, action, shown }) => {
    const page = await open([session]);

    await press(page, 'alpha', action);

    const at = focused(page.root);
    expect({ shown: outline(page.root), tag: at.nodeName, chip: norm(at.textContent) }).toEqual({ shown, tag: 'BUTTON', chip: expect.stringMatching(/^warm\s*0\b/) as unknown });
  });
});

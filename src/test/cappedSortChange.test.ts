import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sessionsOf, TITLES } from './cappedFixtures';
import { settle } from './detailsRig';
import { openMode, restoreStorage, type ModePage } from './displayModeRig';
import { elementsIn, type FakeElement } from './fakePage';
import { HOUR, T0 } from './jsonl';

// ui-revision Failure 34: a table sort changes while "Show all N" is closed: the cap applies to the new order,
// so the first 50 of the new order show. The sort changes by pressing the sort button of the header carrying
// aria-sort (ticket #48: sort headers are buttons in a th; aria-sort ascending or descending), which reverses
// its direction (ledger Ruling 2). openMode gives the mounted tree's root, where aria-sort is read; it loads the
// application modules afresh, so Sessions is imported inside the build.

const pages: ModePage[] = [];

afterEach(async () => {
  for (const page of pages.splice(0)) await page.unmount();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const NOW = T0 + 4 * HOUR;
const SORTED = ['ascending', 'descending'];

function sortedHeader(root: FakeElement): FakeElement | undefined {
  return elementsIn(root).find((e) => e.nodeName === 'TH' && SORTED.includes(e.getAttribute('aria-sort') ?? ''));
}

/** Presses the sort button in the sorted header, as Enter on it does, and lets React draw; returns the direction it had. */
async function pressSortedHeader(root: FakeElement): Promise<string | null> {
  const header = sortedHeader(root);
  const button = header === undefined ? undefined : elementsIn(header).find((e) => e.nodeName === 'BUTTON');
  if (header === undefined || button === undefined) throw new Error('the Sessions table has no sorted header with a button');
  const before = header.getAttribute('aria-sort');
  button.focus();
  button.fire('click');
  await settle();
  return before;
}

describe('Sessions sort change while capped', () => {
  it('shows the first 50 of the new order after the sort changes while closed', async () => {
    const page = await openMode(
      { kind: 'working' },
      async () => createElement((await import('../ui/screens/Sessions')).Sessions, { onOpen: () => undefined }),
      NOW,
      [[['sessions'], sessionsOf(51)]],
    );
    pages.push(page);

    const before = await pressSortedHeader(page.root);

    const text = page.text();
    const after = sortedHeader(page.root)?.getAttribute('aria-sort') ?? null;
    expect([
      { before: 'descending', after: 'ascending', hidden: ['session 51'] },
      { before: 'ascending', after: 'descending', hidden: ['session 01'] },
    ]).toContainEqual({ before, after, hidden: TITLES.filter((title) => !text.includes(title)) });
  });
});

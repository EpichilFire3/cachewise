import type { QueryKey } from '@tanstack/react-query';
import { createElement, type ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SessionsResponse } from '../server/app';
import { listsIn, type ModePage, openMode, restoreStorage } from './displayModeRig';
import { elementsIn, FakeElement } from './fakePage';
import { removeTempDirs } from './jsonl';
import { SESSION_ID } from './liveFixtures';
import { popovers, textIn, withoutPopovers } from './screens';
import { NOW, WAITING } from './shellFixtures';
import { screenData } from './shellScreens';
import { sessionsResponse } from './themeScreens';

// Spec Behaviour 18: "In Accessible, the same information is shown with nothing behind hover, icon or
// colour alone: an icon carries its text label; ... a colour cue carries its word (warm, cold, more, less);
// a popover's working is printed under its figure, as a definition list, and a table row's working is
// printed in an expanded row under that row, not inside the cell ... Given Accessible on, when the Sessions
// table renders, then each row's working appears in a full-width row beneath it, no cell is wider than in
// Regular, and no element carries information only in a popover." Behaviour 19: no item of behaviour 18
// is left out on any screen. The mode is set through setDisplayMode before the tree mounts on the fake page
// of displayModeRig.ts (ledger Ruling E). WorkingList (bundle): "the figure is the term and each line of
// its working a definition"; a line ends at a newline.

const pages: ModePage[] = [];

/** Mounts what `load` builds with the display mode set to Accessible. */
async function inAccessible(load: () => Promise<ReactElement>, data: [QueryKey, unknown][] = []): Promise<ModePage> {
  const page = await openMode(
    { kind: 'working' },
    async () => {
      const { setDisplayMode } = await import('../ui/lib/displayMode');
      setDisplayMode('accessible');
      return load();
    },
    NOW,
    data,
  );
  pages.push(page);
  return page;
}

afterEach(async () => {
  for (const page of pages.splice(0)) await page.unmount();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

function figure(tip: string, value: string): () => Promise<ReactElement> {
  return async () => {
    const { Tip } = await import('../ui/components/Tip');
    return createElement(Tip, { tip, children: value });
  };
}

describe('a figure in Accessible', () => {
  it('prints its working under it as a definition list', async () => {
    const page = await inAccessible(figure('alpha inputs qx1', '12'));

    expect(listsIn(page.root)).toEqual([{ terms: ['12'], definitions: ['alpha inputs qx1'] }]);
  });

  it('prints each line of a two-line working as its own definition', async () => {
    const page = await inAccessible(figure('line one qx2\nline two qx3', '34'));

    expect(listsIn(page.root)).toEqual([{ terms: ['34'], definitions: ['line one qx2', 'line two qx3'] }]);
  });
});

describe('an icon in Accessible', () => {
  it('prints its label as text a reader sees', async () => {
    const page = await inAccessible(async () => {
      const { Icon } = await import('../ui/components/Icon');
      return createElement(Icon, { name: 'clock', label: 'Due qx4' });
    });

    expect(page.text()).toContain('due qx4');
  });
});

describe('a colour cue in Accessible', () => {
  const words: { kind: 'warm' | 'cold' | 'more' | 'less'; word: string }[] = [
    { kind: 'warm', word: 'warm' },
    { kind: 'cold', word: 'cold' },
    { kind: 'more', word: 'more' },
    { kind: 'less', word: 'less' },
  ];

  it.each(words)('prints the word $word with the $kind cue', async ({ kind, word }) => {
    const page = await inAccessible(async () => {
      const { Cue } = await import('../ui/components/Cue');
      return createElement(Cue, { kind });
    });

    expect(page.text()).toContain(word);
  });
});

/** What GET /api/sessions serves for two sessions: the theme fixture's session and a copy with its own id. */
function twoSessions(): SessionsResponse {
  const one = sessionsResponse();
  const [first] = one.sessions;
  if (first === undefined) throw new Error('the fixture has no session');
  return { ...one, sessions: [first, { ...first, id: 'sess-2' }] };
}

async function sessionsInAccessible(): Promise<ModePage> {
  return inAccessible(
    async () => {
      const { Sessions } = await import('../ui/screens/Sessions');
      return createElement(Sessions, { onOpen: () => undefined });
    },
    [[['sessions'], twoSessions()]],
  );
}

const childElements = (element: FakeElement): FakeElement[] => element.childNodes.filter((node): node is FakeElement => node instanceof FakeElement);

const span = (cell: FakeElement): number => Number(cell.getAttribute('colspan') ?? '1');

/** The first table on the page: its column count, from its header row, and its body rows. */
function sessionsTable(page: ModePage): { columns: number; rows: FakeElement[] } {
  const table = elementsIn(page.root).find((e) => e.nodeName === 'TABLE');
  const elements = table === undefined ? [] : elementsIn(table);
  const head = elements.find((e) => e.nodeName === 'THEAD');
  const headRow = head === undefined ? undefined : elementsIn(head).find((e) => e.nodeName === 'TR');
  const columns = headRow === undefined ? 0 : childElements(headRow).reduce((sum, cell) => sum + span(cell), 0);
  const body = elements.find((e) => e.nodeName === 'TBODY');
  return { columns, rows: body === undefined ? [] : childElements(body).filter((e) => e.nodeName === 'TR') };
}

/** A working row is one cell spanning every column and holding a definition list; any other row is a session's. */
function kindOf(row: FakeElement, columns: number): 'working' | 'session' {
  const cells = childElements(row);
  const [only] = cells;
  const spansAll = cells.length === 1 && only !== undefined && span(only) === columns && columns > 0;
  return spansAll && elementsIn(row).some((e) => e.nodeName === 'DL') ? 'working' : 'session';
}

describe('the Sessions table in Accessible', () => {
  it("puts each row's working in a full-width row beneath it", async () => {
    const page = await sessionsInAccessible();
    const { columns, rows } = sessionsTable(page);

    expect(rows.slice(0, 4).map((row) => kindOf(row, columns))).toEqual(['session', 'working', 'session', 'working']);
  });

  it("prints no working and no popover inside a session row's cells", async () => {
    const page = await sessionsInAccessible();
    const { columns, rows } = sessionsTable(page);
    const sessionCells = rows.filter((row) => kindOf(row, columns) === 'session').flatMap(childElements);

    expect({
      cells: sessionCells.length > 0,
      holding: sessionCells.filter((cell) => elementsIn(cell).some((e) => e.nodeName === 'DL' || e.hasAttribute('popover'))).length,
    }).toEqual({ cells: true, holding: 0 });
  });
});

describe('information in Accessible', () => {
  const none = (): Promise<[QueryKey, unknown][]> => Promise.resolve([]);
  const screens: { name: string; load: () => Promise<ReactElement>; data: () => Promise<[QueryKey, unknown][]> }[] = [
    { name: 'a figure', load: figure('alpha inputs qx1', '12'), data: none },
    {
      name: 'a live card',
      load: async () => {
        const { LiveCard } = await import('../ui/components/LiveCard');
        return createElement(LiveCard, { card: WAITING });
      },
      data: none,
    },
    {
      name: 'Sessions',
      load: async () => {
        const { Sessions } = await import('../ui/screens/Sessions');
        return createElement(Sessions, { onOpen: () => undefined });
      },
      data: screenData,
    },
    {
      name: 'Session detail',
      load: async () => {
        const { SessionDetail } = await import('../ui/screens/SessionDetail');
        return createElement(SessionDetail, { id: SESSION_ID });
      },
      data: screenData,
    },
    {
      name: 'Replay',
      load: async () => {
        const { Replay } = await import('../ui/screens/Replay');
        return createElement(Replay);
      },
      data: screenData,
    },
    {
      name: 'Settings',
      load: async () => {
        const { Settings } = await import('../ui/screens/Settings');
        return createElement(Settings);
      },
      data: screenData,
    },
  ];

  it.each(screens)('leaves nothing only in a popover on $name', async ({ load, data }) => {
    const page = await inAccessible(load, await data());
    const markup = page.markup();
    const shown = textIn(withoutPopovers(markup));

    expect({ drawn: shown.length > 0, onlyInPopover: popovers(markup).filter((text) => !shown.includes(text)) }).toEqual({ drawn: true, onlyInPopover: [] });
  });
});

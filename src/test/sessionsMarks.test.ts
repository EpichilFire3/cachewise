import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SessionSummary } from '../server/app';
import { sessionsOf } from './cappedFixtures';
import { norm } from './detailsRig';
import { restoreStorage } from './displayModeRig';
import { elementsIn, FakeElement } from './fakePage';
import { HOUR, T0 } from './jsonl';
import { besideButton, buttonNamed, buttonsNamed, focused, openTable, pressButton, pressNamed, REASON, type TablePage } from './marksRig';
import { hovers, popovers, textIn, withoutPopovers } from './screens';

// Ticket #76 on All sessions: spec e5-continue-screen Behaviour 26 (the person's own name,
// the sort by the name shown), 27 (the mark of an archived session and its Restore, in the words of spec L1 Behaviour
// 48) and Failure 39 (a failure in the row). The rows are cappedFixtures.ts's "Session kk", started k hours after T0.

const pages: TablePage[] = [];

afterEach(async () => {
  for (const page of pages.splice(0)) await page.close();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const ALL = sessionsOf(51);

function session(k: 1 | 2 | 3, marks?: SessionSummary['marks']): SessionSummary {
  const found = ALL.sessions.find((s) => s.id === `sess-0${k}`);
  if (found === undefined) throw new Error(`the fixture has no session ${k}`);
  return marks === undefined ? found : { ...found, marks };
}

async function open(...sessions: SessionSummary[]): Promise<TablePage> {
  const page = await openTable({ ...ALL, sessions }, T0 + 60 * HOUR);
  pages.push(page);
  return page;
}

const rowsIn = (page: TablePage): FakeElement[] => elementsIn(page.root).filter((e) => e.nodeName === 'TR');

function rowOf(page: TablePage, name: string): FakeElement {
  const row = rowsIn(page).find((e) => norm(e.textContent).includes(name));
  if (row === undefined) throw new Error(`no row names ${name}`);
  return row;
}

const cellsOf = (row: FakeElement): FakeElement[] => row.childNodes.filter((e): e is FakeElement => e instanceof FakeElement);

/** The sort button of the column whose cell in this session's row holds its name. */
function nameHeading(page: TablePage, name: string): FakeElement {
  const at = cellsOf(rowOf(page, name)).findIndex((cell) => norm(cell.textContent).includes(name));
  const head = cellsOf(rowsIn(page)[0] ?? page.root)[at];
  if (head === undefined) throw new Error('the name column has no heading');
  return buttonNamed(head, /./);
}

const ARCHIVED = { droppedAt: T0 + 50 * HOUR };
const RESTORE = /^restore\b/;

/** Whether the row carries the "Archived" mark, and how many Restore buttons it has (spec L1 Behaviour 48). */
const markOn = (page: TablePage, name: string): { archived: boolean; restore: number } => {
  const row = rowOf(page, name);
  return { archived: elementsIn(row).some((e) => norm(e.textContent) === 'archived'), restore: buttonsNamed(row, RESTORE).length };
};

describe('the name in All sessions', () => {
  // Spec ui-declutter-and-cache-actions Behaviour 6: a tooltip exists only on a rounded figure, so a name has none.
  it("shows the person's own name with no hover holding the title", async () => {
    const page = await open(session(1, { name: 'Dawn optics' }));

    const markup = page.markup();
    const hover = [...hovers(markup), ...popovers(markup)];
    expect({ shown: textIn(withoutPopovers(markup)).includes('Dawn optics'), title: hover.some((text) => text.includes('Session 01')) }).toEqual({ shown: true, title: false });
  });

  // By title and by start Session 02 is in the middle, in either direction; by the names shown Session 03 is.
  it('sorts by the name shown', async () => {
    const page = await open(session(1, { name: 'Zenith' }), session(2), session(3));

    await pressButton(page, nameHeading(page, 'zenith'));

    const order = rowsIn(page).flatMap((row) => ['zenith', 'session 02', 'session 03'].filter((name) => norm(row.textContent).includes(name)));
    expect({ count: order.length, middle: order[1] }).toEqual({ count: 3, middle: 'session 03' });
  });
});

describe('an archived session in All sessions', () => {
  it('marks an archived row and offers Restore on it alone', async () => {
    const page = await open(session(1, ARCHIVED), session(2));

    expect({ archived: markOn(page, 'session 01'), other: markOn(page, 'session 02') }).toEqual({ archived: { archived: true, restore: 1 }, other: { archived: false, restore: 0 } });
  });

  it('takes the mark off and focuses the name on Restore', async () => {
    const page = await open(session(1, { ...ARCHIVED, pinned: true }), session(2));

    await pressNamed(page, rowOf(page, 'session 01'), RESTORE);

    const at = focused(page.root);
    expect({ row: markOn(page, 'session 01'), kept: page.server.kept('sess-01'), focus: { tag: at.nodeName, text: norm(at.textContent) } }).toEqual({
      row: { archived: false, restore: 0 },
      kept: { pinned: true },
      focus: { tag: expect.stringMatching(/^(?:A|BUTTON)$/) as unknown, text: expect.stringContaining('session 01') as unknown },
    });
  });

  it('says so in the row when Restore could not be saved', async () => {
    const page = await open(session(1, ARCHIVED), session(2));
    page.server.taking = 'unreachable';

    await pressNamed(page, rowOf(page, 'session 01'), RESTORE);

    const said = besideButton(buttonNamed(rowOf(page, 'session 01'), RESTORE), /could not save/);
    expect({ says: said.includes('could not save') && said.includes(REASON), other: said.includes('session 02'), row: markOn(page, 'session 01') }).toEqual({
      says: true,
      other: false,
      row: { archived: true, restore: 1 },
    });
  });
});

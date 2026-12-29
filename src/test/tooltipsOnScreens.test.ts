import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Route } from '../ui/lib/route';
import { beyondFigure, triggersIn, workingsIn } from './chartTipsRig';
import { holdFrames } from './conceptRig';
import { norm } from './detailsRig';
import { type ModePage, openMode, restoreStorage } from './displayModeRig';
import { elementsIn, FakeElement, type FakeNode } from './fakePage';
import { FIGURE_SCREENS, figureScreens } from './figureScreens';
import { removeTempDirs } from './jsonl';
import { NOW } from './shellFixtures';

// Spec ui-declutter-and-cache-actions Behaviour 6 (ticket #93) over every screen, drawn in the Shell in Regular from
// figureScreens.ts, whose costs all have a range: every tooltip is opened by a hover and read, and every table's
// triggers are placed under their column's heading.

/** Each mounts the whole Shell from modules loaded afresh, and hovers every trigger. */
const SCREEN_MS = 30_000;

const pages: ModePage[] = [];

afterEach(async () => {
  for (const page of pages.splice(0)) await page.unmount();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

async function openScreen(route: (sessionId: string) => Route): Promise<ModePage> {
  const { data, sessionId } = await figureScreens();
  const page = await openMode(
    { kind: 'working', mode: 'regular' },
    async () => createElement((await import('../ui/Shell')).Shell, { route: route(sessionId) }),
    NOW,
    data,
  );
  pages.push(page);
  return page;
}

const wordCount = (text: string): number => text.trim().split(/\s+/).length;

const tooLong = (tips: (string | null)[]): string[] => tips.filter((tip): tip is string => tip !== null && wordCount(tip) > 12);

describe('every tooltip in Regular', () => {
  // beyondFigure (chartTipsRig.ts) keeps what is not an exact count and a dollar range, so a price, a multiplier, a
  // formula and advice are all in it.
  it.each(FIGURE_SCREENS)(
    'holds at most 12 words, and only an exact count and a range, on $name',
    async ({ route }) => {
      const page = await openScreen(route);

      const tips = await workingsIn(page.root);

      expect({ opened: tips.some((tip) => tip !== null && tip !== ''), long: tooLong(tips), beyond: beyondFigure(tips) }).toEqual({ opened: true, long: [], beyond: [] });
    },
    SCREEN_MS,
  );

  it(
    'holds at most 12 words, and only an exact count and a range, on the concept',
    async () => {
      // The player plays on open (ticket #102, Behaviour 73), so it asks for a frame as it mounts.
      holdFrames();
      const page = await openScreen(() => ({ name: 'concept' }));

      const tips = await workingsIn(page.root);

      expect({ drawn: page.text() !== '', long: tooLong(tips), beyond: beyondFigure(tips) }).toEqual({ drawn: true, long: [], beyond: [] });
    },
    SCREEN_MS,
  );
});

const isCell = (node: FakeNode): node is FakeElement => node instanceof FakeElement && (node.nodeName === 'TD' || node.nodeName === 'TH');

const spanOf = (cell: FakeElement): number => Number(cell.getAttribute('colspan') ?? '1');

/** The headings of a table's first row, one for each column a heading spans. */
function headingsOf(table: FakeElement): string[] {
  const row = elementsIn(table).find((element) => element.nodeName === 'TR');
  return (row?.childNodes ?? []).filter(isCell).flatMap((cell) => Array.from({ length: spanOf(cell) }, () => norm(cell.textContent)));
}

interface RowTriggers {
  /** The row's text, to name it in a failure. */
  row: string;
  /** The heading over each trigger of the row. */
  under: string[];
  headings: string[];
}

/** The rows under each table's headings that hold a tooltip trigger. */
function triggeredRows(root: FakeElement): RowTriggers[] {
  const tables = elementsIn(root).filter((element) => element.nodeName === 'TABLE');
  return tables.flatMap((table) => {
    const headings = headingsOf(table);
    const rows = elementsIn(table).filter((element) => element.nodeName === 'TR');
    return rows.map((row): RowTriggers => {
      const cells = row.childNodes.filter(isCell);
      const under = triggersIn(row).map(({ element }) => {
        const at = cells.findIndex((cell) => cell.contains(element));
        const column = cells.slice(0, at).reduce((sum, cell) => sum + spanOf(cell), 0);
        return headings[column] ?? 'no heading';
      });
      return { row: norm(row.textContent), under, headings };
    });
  }).filter(({ under }) => under.length > 0);
}

const COST = /\bcost\b/;
const TOKENS = /\btokens\b/;

/** The heading a row's trigger belongs under: Cost where the table has it, else Tokens, else any. */
function ownHeading(headings: string[]): RegExp {
  return [COST, TOKENS].find((kind) => headings.some((heading) => kind.test(heading))) ?? /^/;
}

describe('the tooltip triggers of a table', () => {
  // What-if has no table with a cost by the owner's ruling of 2026-12-29 (spec ui-declutter Addendum 4).
  const tabled = FIGURE_SCREENS.filter(({ name }) => ['All sessions', 'a session'].includes(name));

  it.each(tabled)(
    'are at most one a row, in its Cost cell, on $name',
    async ({ route }) => {
      const page = await openScreen(route);

      const rows = triggeredRows(page.root);

      expect({
        inCost: rows.some(({ under }) => under.some((heading) => COST.test(heading))),
        crowded: rows.filter(({ under }) => under.length > 1),
        misplaced: rows.filter(({ under, headings }) => !under.every((heading) => ownHeading(headings).test(heading))),
      }).toEqual({ inCost: true, crowded: [], misplaced: [] });
    },
    SCREEN_MS,
  );
});

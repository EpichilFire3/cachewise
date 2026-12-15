import { createElement, Fragment, type ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Details, DetailsButton } from '../ui/components/Details';
import { LiveCard } from '../ui/components/LiveCard';
import { Tip } from '../ui/components/Tip';
import { Replay } from '../ui/screens/Replay';
import { SessionDetail } from '../ui/screens/SessionDetail';
import { Sessions } from '../ui/screens/Sessions';
import { Settings } from '../ui/screens/Settings';
import { mount, norm, type Page, type Region } from './detailsRig';
import { removeTempDirs } from './jsonl';
import { SESSION_ID } from './liveFixtures';
import { NOW, WAITING } from './shellFixtures';
import { screenData } from './shellScreens';
import { declared, rulesCovering, type El } from './theme';

// Ticket #25, criterion 5 (WCAG 4.1.2, 1.3.1, 2.1.1) under the owner's rulings: one "show details"
// control per table, and one per section for the figures outside any table, each placed with what it
// reveals, and each revealing the inputs of its figures visibly and to assistive technology. The tree is
// mounted on a fake page (detailsRig.ts) and the control is clicked, as Enter on a focused button does.
// Shown means page text outside any hidden or aria-hidden element and outside any element the theme's
// stylesheet hides; a title attribute is not page text.

const pages: Page[] = [];

async function open(tree: Parameters<typeof mount>[0]): Promise<Page> {
  const page = await mount(tree, NOW);
  pages.push(page);
  return page;
}

afterEach(async () => {
  // Each page unmounts and settles before the globals it stubbed are removed.
  for (const page of pages.splice(0)) await page.unmount();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

const ALPHA = 'alpha inputs qx1';
const BRAVO = 'bravo inputs qx2';
const CHARLIE = 'charlie inputs qx3';

/** One Details: its control and a figure for each tip. */
function card(name: string, tips: string[]) {
  const children = createElement(
    Fragment,
    null,
    createElement(DetailsButton, { of: name }),
    ...tips.map((tip, i) => createElement(Tip, { key: tip, tip, children: String(10 + i) })),
  );
  return createElement(Details, { children });
}

/** Whether the element is kept from a reader: hidden, aria-hidden, or hidden by a rule of the theme. */
function hides(el: El): boolean {
  const covering = rulesCovering(el);
  return (
    el.attrs.includes('hidden') ||
    el.attrs.includes('aria-hidden') ||
    declared(covering, ['display']).includes('none') ||
    declared(covering, ['visibility']).includes('hidden') ||
    declared(covering, ['clip', 'clip-path']).some((v) => !['auto', 'none'].includes(v))
  );
}

describe('Show details', () => {
  it("shows each figure's inputs as page text once Show details is pressed", async () => {
    const page = await open(card('Costs', [ALPHA, BRAVO]));
    const before = page.text();

    await page.press('show details');

    const after = page.text();
    expect({ before: [ALPHA, BRAVO].filter((tip) => before.includes(tip)), after: [ALPHA, BRAVO].filter((tip) => after.includes(tip)) }).toEqual({
      before: [],
      after: [ALPHA, BRAVO],
    });
  });

  it('keeps the shown inputs out of hidden or visually hidden elements', async () => {
    const page = await open(card('Costs', [ALPHA]));

    await page.press('show details');

    const around = page.around(ALPHA);
    expect({ found: around.length > 0, hiding: around.filter(hides) }).toEqual({ found: true, hiding: [] });
  });

  it('shows the inputs of its own Details only', async () => {
    const page = await open(createElement(Fragment, null, card('Costs', [ALPHA]), card('Tokens', [CHARLIE])));

    await page.press('show details', 0);

    const text = page.text();
    expect({ own: text.includes(ALPHA), other: text.includes(CHARLIE) }).toEqual({ own: true, other: false });
  });

  it('shows every hover of a live card as page text once each of its Show details controls is pressed', async () => {
    const page = await open(createElement(LiveCard, { card: WAITING }));
    const hovers = page
      .titles()
      .filter((t) => t.role !== 'meter')
      .map((t) => norm(t.title));

    // Last first, so a pressed control that changes its own words leaves the others where they were.
    for (const nth of [...page.places('show details').keys()].toReversed()) await page.press('show details', nth);

    const text = page.text();
    expect({ hovers: hovers.length > 0, unshown: hovers.filter((hover) => !text.includes(hover)) }).toEqual({ hovers: true, unshown: [] });
  });
});

const SCREENS: { name: string; screen: () => ReactElement }[] = [
  { name: 'Sessions', screen: () => createElement(Sessions, { onOpen: () => undefined }) },
  { name: 'Session detail', screen: () => createElement(SessionDetail, { id: SESSION_ID, onBack: () => undefined }) },
  { name: 'Replay', screen: () => createElement(Replay) },
  { name: 'Settings', screen: () => createElement(Settings) },
];

type Seeded = Awaited<ReturnType<typeof screenData>>;

/** The screen on a fresh page, the queries seeded; with `nth`, that Show details control pressed first. Unmounted before it returns. */
async function drawn(screen: ReactElement, data: Seeded, nth?: number): Promise<{ tables: Region[]; places: number[] }> {
  const page = await mount(screen, NOW, data);
  try {
    if (nth !== undefined) await page.press('show details', nth);
    return { tables: page.tables(), places: page.places('show details') };
  } finally {
    await page.unmount();
  }
}

/**
 * Placed with the table: inside it, or beside it with no other table and no other Show details control
 * between the two, and not inside another table.
 */
function placedWith(at: number, table: Region, tables: Region[], places: number[]): boolean {
  const inside = (t: Region) => at > t.start && at <= t.end;
  if (inside(table)) return true;
  if (tables.some((t) => t !== table && inside(t))) return false;
  const [low, high] = at < table.start ? [at, table.start] : [table.end, at];
  const between = (p: number) => p > low && p < high;
  return !tables.some((t) => t !== table && between(t.start)) && !places.some((p) => p !== at && between(p));
}

/**
 * For each table whose figures' inputs are not shown at first, what is wrong with its control: none or
 * several reveal them, the one that does reveals another table's as well, or it is not placed with the table.
 */
async function tableControls(screen: () => ReactElement): Promise<string[]> {
  const data = await screenData();
  const { tables, places } = await drawn(screen(), data);
  const unshown = tables.map((table) => table.hovers.filter((hover) => !table.text.includes(hover)));
  const pressed: { tables: Region[] }[] = [];
  for (const nth of places.keys()) pressed.push(await drawn(screen(), data, nth));
  const reveals = (nth: number, j: number): boolean => {
    const text = pressed[nth]?.tables[j]?.text ?? '';
    return (unshown[j] ?? []).every((hover) => text.includes(hover));
  };
  const hiding = [...unshown.keys()].filter((j) => (unshown[j] ?? []).length > 0);
  return hiding.flatMap((j) => {
    const table = tables[j];
    const revealers = [...pressed.keys()].filter((nth) => reveals(nth, j));
    const [only] = revealers;
    if (table === undefined || revealers.length !== 1 || only === undefined) return [`table ${j + 1}: ${revealers.length} controls reveal its figures`];
    if (hiding.some((k) => k !== j && reveals(only, k))) return [`table ${j + 1}: its control reveals another table's figures too`];
    return placedWith(places[only] ?? -1, table, tables, places) ? [] : [`table ${j + 1}: the control that reveals it is not placed with it`];
  });
}

describe('Show details on a screen', () => {
  // Owner's ruling: one control per table, placed with what it reveals.
  it.each(SCREENS)("reveals each table's figures on $name by one control placed with that table", async ({ screen }) => {
    const wrong = await tableControls(screen);

    expect(wrong).toEqual([]);
  });

  it("finds a table on the Sessions screen whose figures' inputs wait for its control", async () => {
    const { tables } = await drawn(createElement(Sessions, { onOpen: () => undefined }), await screenData());

    expect(tables.some((table) => table.hovers.some((hover) => !table.text.includes(hover)))).toBe(true);
  });
});

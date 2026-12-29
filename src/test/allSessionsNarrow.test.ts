import type { QueryKey } from '@tanstack/react-query';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContinueResponse, SessionsResponse } from '../server/app';
import { shownOrder } from './continueFixtures';
import { chainAt, elementsNamed, inheritedAt, pixels } from './controlRig';
import { norm, settle } from './detailsRig';
import { type ModePage, namesOf, restoreStorage } from './displayModeRig';
import { clickOn, elementsIn, FakeElement } from './fakePage';
import { getJson, HOUR, jsonl, loadFixture, removeTempDirs, T0, type Files, type Usage } from './jsonl';
import { withOrigin } from './origins';
import { MIN } from './replayFixtures';
import { PRICED, requestLine } from './rewriteTotalsFixtures';
import { liveResponse } from './shellFixtures';
import { said } from './statementText';
import { customTitle } from './titles';
import { givenAt, isShown, openAtWidth, readAt } from './widthRig';

// All sessions on a phone and between 40rem and 60rem: spec ui-declutter-and-cache-actions Behaviour 92. 40rem is 640 px
// and 60rem is 960 px. The suite has no layout, so what is seen at a width is what the stylesheets and matchMedia leave
// shown there (widthRig.ts); the height of the tab and its three lines are measured in a browser. Text is lower case.

const pages: ModePage[] = [];

beforeEach(() => {
  vi.stubEnv('TZ', 'UTC');
});

afterEach(async () => {
  for (const page of pages.splice(0)) await page.unmount();
  restoreStorage();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

/** One session in a project folder of its own name. */
const logOf = (id: string, title: string, project: string, ...requests: [at: number, usage: Usage][]): Files => ({
  [`proj-${id}/sess-${id}.jsonl`]: jsonl(
    ...[customTitle(title, `sess-${id}`), ...requests.map(([at, usage], k) => requestLine(`msg_${id}${k}`, at, usage, PRICED))].map((line) => withOrigin(line, { cwd: `/home/a/${project}` })),
  ),
});

/**
 * Three sessions that each of the six choices puts in an order of its own. PRICED is $2 per million input and $0.10 per
 * million read, and a 5-minute write is $2.50. Alpha: 1 request at 12:00, 100,000 read, $0.01. Bravo: 3 requests to 13:00,
 * 60,000 written, $0.15. Charlie: 2 requests to 11:00, 200,000 input, $0.40.
 */
const THREE: Files = {
  ...logOf('a', 'Alpha', 'quartz', [T0 + 2 * HOUR, { read: 100_000 }]),
  ...logOf('b', 'Bravo', 'topaz', [T0, { write5m: 20_000 }], [T0 + HOUR, { write5m: 20_000 }], [T0 + 3 * HOUR, { write5m: 20_000 }]),
  ...logOf('c', 'Charlie', 'ruby', [T0 + 30 * MIN, { input: 100_000 }], [T0 + HOUR, { input: 100_000 }]),
};

const NOW = T0 + 30 * HOUR;

async function openAt(width: number): Promise<ModePage> {
  const { app } = await loadFixture(THREE);
  const data: [QueryKey, unknown][] = [
    [['sessions'], await getJson<SessionsResponse>(app, '/api/sessions')],
    [['continue'], await getJson<ContinueResponse>(app, '/api/continue')],
    [['live'], { ...liveResponse([]), now: NOW }],
  ];
  const page = await openAtWidth(width, async () => createElement((await import('../ui/screens/Sessions')).Sessions), NOW, data);
  pages.push(page);
  return page;
}

const named = (page: ModePage, tag: string): FakeElement[] => elementsIn(page.root).filter((e) => e.nodeName === tag);

const selectsAt = (page: ModePage, width: number): FakeElement[] => named(page, 'SELECT').filter((e) => isShown(e, width));

const optionsOf = (select: FakeElement | undefined): FakeElement[] => (select === undefined ? [] : elementsIn(select).filter((e) => e.nodeName === 'OPTION'));

/** Picks the choice in the select shown at the width, as a person does. */
async function choose(page: ModePage, width: number, choice: string): Promise<void> {
  const [select] = selectsAt(page, width);
  const options = optionsOf(select);
  const picked = options.find((option) => norm(option.textContent) === norm(choice));
  if (select === undefined || picked === undefined) throw new Error(`the sort control offers no ${choice}`);
  for (const option of options) option.selected = option === picked;
  select.value = picked.getAttribute('value') ?? picked.textContent;
  select.fire('change');
  await settle();
}

const order = (page: ModePage): string[] => shownOrder(norm(page.root.textContent), ['alpha', 'bravo', 'charlie']);

const HEADINGS = ['session', 'project', 'state', 'last active', 'requests', 'tokens', 'cost'];

/** The table of sessions: the one with a heading Last active. */
function tableOf(page: ModePage): FakeElement {
  const table = named(page, 'TABLE').find((e) => elementsIn(e).some((th) => th.nodeName === 'TH' && norm(th.textContent).startsWith('last active')));
  if (table === undefined) throw new Error('the screen has no table with the heading Last active');
  return table;
}

const headersOf = (page: ModePage): FakeElement[] => elementsIn(tableOf(page)).filter((e) => e.nodeName === 'TH');

/** The innermost element that holds the session's title and a dollar figure: its row or its block. */
function blockOf(page: ModePage, title: string): FakeElement {
  const block = elementsIn(page.root)
    .filter((e) => norm(e.textContent).includes(title) && e.textContent.includes('$'))
    .at(-1);
  if (block === undefined) throw new Error(`no element holds ${title} and its cost`);
  return block;
}

describe('sorting All sessions on a phone', () => {
  it('offers Session, Project, Last active, Requests, Tokens and Cost in one select labelled Sort by', async () => {
    const page = await openAt(390);

    const selects = selectsAt(page, 390);
    const labelled = selects.filter((select) => namesOf(select, elementsIn(page.root)).some((name) => name.startsWith('sort by')));
    expect({ selects: selects.length, labelled: labelled.length, options: optionsOf(selects[0]).map((option) => option.textContent.trim()).sort() }).toEqual({
      selects: 1,
      labelled: 1,
      options: ['Cost', 'Last active', 'Project', 'Requests', 'Session', 'Tokens'],
    });
  });

  const widths: { width: number; select: number; headers: boolean }[] = [
    { width: 390, select: 1, headers: false },
    { width: 640, select: 1, headers: false },
    { width: 641, select: 0, headers: true },
    { width: 1440, select: 0, headers: true },
  ];

  it.each(widths)('sorts by the select at 40rem and below and by the headers above: $width px', async ({ width, select, headers }) => {
    const page = await openAt(width);

    const buttons = named(page, 'TH').flatMap((th) => elementsIn(th).filter((e) => e.nodeName === 'BUTTON' && isShown(e, width)));
    expect({ select: selectsAt(page, width).length, headers: buttons.length > 0 }).toEqual({ select, headers });
  });

  // Names A to Z, Last active newest first, numbers largest first. Another choice is made first, so that the order the
  // screen opens in proves nothing.
  const choices: { choice: string; from: string; expected: string[] }[] = [
    { choice: 'Session', from: 'Cost', expected: ['alpha', 'bravo', 'charlie'] },
    { choice: 'Project', from: 'Cost', expected: ['alpha', 'charlie', 'bravo'] },
    { choice: 'Last active', from: 'Cost', expected: ['bravo', 'alpha', 'charlie'] },
    { choice: 'Requests', from: 'Cost', expected: ['bravo', 'charlie', 'alpha'] },
    { choice: 'Tokens', from: 'Session', expected: ['charlie', 'alpha', 'bravo'] },
    { choice: 'Cost', from: 'Session', expected: ['charlie', 'bravo', 'alpha'] },
  ];

  it.each(choices)('puts the sessions in the order of $choice', async ({ choice, from, expected }) => {
    const page = await openAt(390);
    await choose(page, 390, from);

    await choose(page, 390, choice);

    expect(order(page)).toEqual(expected);
  });
});

describe('a session on a phone', () => {
  // "<name>" and the state chip, "<project> - <last active>", "<n> requests - <T> tokens - <cost>".
  it('names each value of a session by its unit or position at 390, with no label word', async () => {
    const page = await openAt(390);

    const text = readAt(blockOf(page, 'bravo'), 390);
    expect({
      missing: ['bravo', 'cold', 'topaz', '3 requests', '60k tokens', '~$0.15'].filter((value) => !text.includes(value)),
      labels: text.match(/\b(?:session|project|state|last active|cost)\b|(?<!\d )\brequests\b|(?<!\d[km]? )\btokens\b/g),
    }).toEqual({ missing: [], labels: null });
  });

  it('keeps Reopen on the session', async () => {
    const page = await openAt(390);
    const all = elementsIn(page.root);

    const reopen = elementsIn(blockOf(page, 'bravo')).filter((e) => ['BUTTON', 'A'].includes(e.nodeName) && isShown(e, 390) && namesOf(e, all).some((name) => /\breopen\b/.test(name)));

    expect(reopen).toHaveLength(1);
  });
});

describe('the table between 40rem and 60rem', () => {
  const FEWER = ['session', 'state', 'last active', 'tokens', 'cost'];
  const widths: { width: number; shown: string[] }[] = [
    { width: 641, shown: FEWER },
    { width: 800, shown: FEWER },
    { width: 959, shown: FEWER },
    { width: 961, shown: HEADINGS },
  ];

  it.each(widths)('shows the columns $shown at $width px', async ({ width, shown }) => {
    const page = await openAt(width);

    const headers = headersOf(page).filter((th) => isShown(th, width));
    const cells = elementsIn(blockOf(page, 'bravo')).filter((e) => ['TD', 'TH'].includes(e.nodeName) && isShown(e, width));
    expect({ columns: HEADINGS.filter((heading) => headers.some((th) => readAt(th, width).startsWith(heading))), cells: cells.length }).toEqual({ columns: shown, cells: headers.length });
  });

  it.each([{ heading: 'session' }, { heading: 'last active' }, { heading: 'tokens' }, { heading: 'cost' }])('sorts by the $heading heading at 800 px', async ({ heading }) => {
    const page = await openAt(800);
    const header = headersOf(page).find((th) => readAt(th, 800).startsWith(heading));
    const button = header === undefined ? undefined : elementsIn(header).find((e) => e.nodeName === 'BUTTON' && isShown(e, 800));
    if (button === undefined) throw new Error(`the heading ${heading} has no button`);

    clickOn(button);
    await settle();

    const sorted = headersOf(page).filter((th) => ['ascending', 'descending'].includes(th.getAttribute('aria-sort') ?? ''));
    expect(sorted.map((th) => HEADINGS.find((name) => norm(th.textContent).startsWith(name)))).toEqual([heading]);
  });

  it('gives the table no least width wider than the window at 641 px', async () => {
    const table = tableOf(await openAt(641));

    const around: FakeElement[] = [];
    for (let at: FakeElement['parentNode'] = table; at instanceof FakeElement; at = at.parentNode) around.push(at);
    const least = around.map((e) => givenAt(e, ['min-width', 'min-inline-size'], 641) ?? 'auto');
    // A share of the window is no wider than the window.
    expect(least.filter((value) => value !== 'auto' && !/^(?:\d\d?|100)%$/.test(value) && !(pixels(value) <= 641))).toEqual([]);
  });
});

describe('the column headers', () => {
  // Sortable or not. The type of a heading is that of the innermost element that holds its words.
  it.each([{ width: 800 }, { width: 1440 }])('gives every column header one type size and one colour at $width px', async ({ width }) => {
    const markup = (await openAt(width)).markup();
    const table = elementsNamed(markup, ['table']).find(({ whole }) => elementsNamed(whole, ['th']).some((th) => said(th.whole).startsWith('last active')));
    if (table === undefined) throw new Error('the screen has no table with the heading Last active');
    const inTable = elementsNamed(markup, ['th']).filter(({ at }) => at > table.at && at < table.at + table.whole.length);
    const headers = inTable.flatMap((th) => {
      const heading = HEADINGS.find((name) => said(th.whole).startsWith(name));
      if (heading === undefined) return [];
      const inner = elementsNamed(th.whole, ['th', 'button', 'span', 'a', 'div', 'abbr'])
        .filter(({ whole }) => said(whole).startsWith(heading))
        .at(-1);
      const chain = chainAt(markup, th.at + (inner?.at ?? 0));
      return [{ heading, size: inheritedAt(chain, ['font-size', 'font'], width), colour: inheritedAt(chain, ['color'], width) }];
    });

    expect({ headers: new Set(headers.map(({ heading }) => heading)).size, sizes: new Set(headers.map(({ size }) => size)).size, colours: new Set(headers.map(({ colour }) => colour)).size }).toEqual({
      headers: 7,
      sizes: 1,
      colours: 1,
    });
  });
});

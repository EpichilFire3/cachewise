import { afterEach, describe, expect, it, vi } from 'vitest';
import { chainAt, elementsNamed, type Placed, valueAt } from './controlRig';
import { removeTempDirs } from './jsonl';
import { textIn, withoutPopovers } from './screens';
import { SCREENS, shellScreen } from './shellScreens';
import { said } from './statementText';
import { bothSheets, type El } from './theme';

// Ticket #94, spec L1 Behaviour 20: "Paragraphs, list items, definitions and captions are at most 68 characters wide;
// charts and tables use the full width. At 40rem and below a table is drawn as one block of labelled values per row."
// The suite has no layout, so both are read as the rules that reach each element of the drawn screens (controlRig.ts).

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

/** Each screen without the popovers it holds closed. */
async function drawnScreens(): Promise<{ name: string; markup: string }[]> {
  return Promise.all(SCREENS.map(async ({ name, route }) => ({ name, markup: withoutPopovers(await shellScreen(route)) })));
}

const LIMIT = 68;
const BLOCKS = /<(?:div|article|section|table|p|ul|ol|dl|figure|details|h[1-6])\b/;

/** Whether a rule keeps the element, or one around it, to 68 characters or fewer. */
function isLimited(chain: El[]): boolean {
  return chain.some((_el, i) => {
    const width = /(\d*\.?\d+)ch\b/.exec(valueAt(chain.slice(0, i + 1), ['max-width', 'max-inline-size']) ?? '')?.[1];
    return width !== undefined && Number(width) <= LIMIT;
  });
}

describe('the width of text', () => {
  /** The texts of the main content long enough to pass the limit; an item that only holds other blocks is not a text. */
  function longTexts(markup: string): Placed[] {
    const main = markup.search(/<main\b/);
    return elementsNamed(markup, ['p', 'li', 'dd', 'figcaption'])
      .filter(({ at, whole }) => at > main && textIn(whole).length > LIMIT && !BLOCKS.test(whole.slice(1)))
      .filter(({ at }) => !chainAt(markup, at).some((el) => el.tag === 'table'));
  }

  it('keeps every paragraph, list item, definition and caption to 68 characters', async () => {
    const texts = (await drawnScreens()).flatMap(({ name, markup }) => longTexts(markup).map(({ at, whole }) => ({ where: `${name}: ${textIn(whole).slice(0, 40)}`, chain: chainAt(markup, at) })));

    expect({ found: texts.length > 0, wide: texts.filter(({ chain }) => !isLimited(chain)).map(({ where }) => where) }).toEqual({ found: true, wide: [] });
  });
});

describe('a table at 40rem and below', () => {
  // 40rem is 640 px.
  const NARROW = 640;

  interface Row {
    where: string;
    markup: string;
    at: number;
    whole: string;
    headings: string[];
    /** The table is marked to stay a table at every width. */
    isKept: boolean;
  }

  /** The rows of values of every table with a row of headings, each with its table's headings. */
  async function rowsOfValues(): Promise<Row[]> {
    return (await drawnScreens()).flatMap(({ name, markup }) =>
      elementsNamed(markup, ['table']).flatMap((table) => {
        const [head, ...rows] = elementsNamed(table.whole, ['tr']);
        const headings = elementsNamed(head?.whole ?? '', ['th']).map(({ whole }) => said(whole));
        return rows
          .filter(({ whole }) => headings.length > 1 && elementsNamed(whole, ['td', 'th']).length === headings.length)
          .map(({ at, whole }) => ({ where: `${name}: ${headings[0] ?? ''}`, markup, at: table.at + at, whole, headings, isKept: /\sclass="[^"]*\bkeep\b/.test(table.open) }));
      }),
    );
  }

  // The owner's ruling of 2026-12-29 (spec ui-declutter Addendum 4): a table of a few short columns stays a table; every other is stacked.
  it('makes every table row a block at 40rem, but for a table kept as one', async () => {
    const rows = (await rowsOfValues()).filter(({ isKept }) => !isKept);

    const unstacked = rows.filter(({ markup, at }) => !/^(?:block|grid|flex)$/.test(valueAt(chainAt(markup, at), ['display'], NARROW) ?? ''));
    expect({ found: rows.length > 0, unstacked: [...new Set(unstacked.map(({ where }) => where))] }).toEqual({ found: true, unstacked: [] });
  });

  it('keeps as a table only one of at most three columns', async () => {
    const kept = (await rowsOfValues()).filter(({ isKept }) => isKept);

    expect({ found: kept.length > 0, wide: [...new Set(kept.filter(({ headings }) => headings.length > 3).map(({ where }) => where))] }).toEqual({ found: true, wide: [] });
  });

  // The first cell names the row. A label is written in the cell, or is an attribute that generated content prints.
  it('labels every value of a stacked row with its column', async () => {
    const printed = bothSheets
      .filter((rule) => rule.selectors.some((selector) => /::?(?:before|after)/.test(selector)))
      .flatMap((rule) => rule.decls.filter(([prop]) => prop === 'content').map(([, value]) => /attr\(\s*([\w-]+)/.exec(value)?.[1] ?? ''))
      .filter((name) => name !== '');
    const isLabelled = (cell: Placed, heading: string): boolean => {
      const labels = printed.map((name) => new RegExp(`\\s${name}="([^"]+)"`).exec(cell.open)?.[1]?.toLowerCase() ?? '').filter((label) => label !== '');
      return heading === '' || labels.some((label) => heading.includes(label) || label.includes(heading)) || said(cell.whole).includes(heading);
    };

    const rows = (await rowsOfValues()).filter(({ isKept }) => !isKept);

    const unlabelled = rows.flatMap(({ where, whole, headings }) =>
      elementsNamed(whole, ['td', 'th'])
        .map((cell, column) => ({ cell, column, heading: headings[column] ?? '' }))
        .filter(({ cell, column, heading }) => column > 0 && said(cell.whole) !== '' && !isLabelled(cell, heading))
        .map(({ heading }) => `${where} / ${heading}`),
    );
    expect({ found: rows.length > 0, unlabelled: [...new Set(unlabelled)] }).toEqual({ found: true, unlabelled: [] });
  });
});

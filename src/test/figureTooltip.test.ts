import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Money } from '../core/pricing';
import type * as FigureModule from '../ui/components/Figure';
import { Tip } from '../ui/components/Tip';
import { triggersIn, workingsIn } from './chartTipsRig';
import { settle } from './detailsRig';
import { type ModePage, openMode, restoreStorage } from './displayModeRig';
import { clickOn, FakeElement, type FakeNode, focusOnto, pointerOff, pointerOnto, pressKey } from './fakePage';
import { CONFIRMED, RANGED, TOKENS } from './figureScreens';
import { NOW } from './shellFixtures';
import { attrOf, bothSheets, declared, elementOf, resolve, rootVars, rulesCovering, unconditional, words } from './theme';

// Spec ui-declutter-and-cache-actions Behaviour 3, 6 and 7 and Failure 4 (ticket #93): a figure as drawn in Regular,
// what its tooltip holds, and how the tooltip opens and closes. The figure is mounted on the fake page of
// displayModeRig.ts; a tooltip is open while the browser's `:popover-open` matches it.

const pages: ModePage[] = [];

afterEach(async () => {
  for (const page of pages.splice(0)) await page.unmount();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

type Figures = typeof FigureModule;

async function regular(draw: (figures: Figures) => ReactElement): Promise<ModePage> {
  const page = await openMode({ kind: 'working', mode: 'regular' }, async () => draw(await import('../ui/components/Figure')), NOW);
  pages.push(page);
  return page;
}

/** The text of a node as it is written, tooltips left out. */
function written(node: FakeNode): string {
  if (node.nodeType === 3) return node.nodeValue ?? '';
  return node instanceof FakeElement && node.hasAttribute('popover') ? '' : node.childNodes.map(written).join('');
}

const shownOn = (page: ModePage): string => written(page.root).replace(/\s+/g, ' ').trim();

const statement =
  (cost: Money | null, tokens = TOKENS) =>
  ({ Statement }: Figures): ReactElement =>
    createElement(Statement, { tokens, cost });

const dollars =
  (cost: Money) =>
  ({ Dollars }: Figures): ReactElement =>
    createElement(Dollars, { cost });

const costCell =
  (cost: Money | null) =>
  ({ CostCell }: Figures): ReactElement =>
    createElement(CostCell, { tokens: TOKENS, cost });

const count =
  (n: number) =>
  ({ Count }: Figures): ReactElement =>
    createElement(Count, { n });

describe('a figure in Regular', () => {
  const rows: { what: string; draw: (figures: Figures) => ReactElement; text: string }[] = [
    { what: 'a cost in prose', draw: statement(RANGED), text: '423K tokens (~$1.06)' },
    { what: 'dollars alone', draw: dollars(RANGED), text: '~$1.06' },
    { what: "a table's cost cell", draw: costCell(RANGED), text: '~$1.06' },
    { what: 'a token count', draw: count(TOKENS), text: '423K tokens' },
  ];

  it.each(rows)('reads $text for $what, with no range', async ({ draw, text }) => {
    expect(shownOn(await regular(draw))).toBe(text);
  });

  const unpriced: { what: string; draw: (figures: Figures) => ReactElement; text: RegExp }[] = [
    { what: 'a cost in prose', draw: statement(null), text: /^423K tokens \(no price[^$]*\)$/ },
    { what: "a table's cost cell", draw: costCell(null), text: /^no price[^$]*$/ },
  ];

  it.each(unpriced)('says no price and no dollar figure for $what of a model with none', async ({ draw, text }) => {
    expect(shownOn(await regular(draw))).toMatch(text);
  });
});

describe("a figure's tooltip", () => {
  const rows: { what: string; draw: (figures: Figures) => ReactElement; tip: string }[] = [
    { what: 'a cost in prose', draw: statement(RANGED), tip: '423,152 tokens. $0.85 to $1.32.' },
    { what: 'a cost in prose at a confirmed price', draw: statement(CONFIRMED), tip: '423,152 tokens.' },
    { what: 'dollars alone', draw: dollars(RANGED), tip: '$0.85 to $1.32.' },
    { what: "a table's cost cell", draw: costCell(RANGED), tip: '423,152 tokens. $0.85 to $1.32.' },
    { what: 'a token count', draw: count(TOKENS), tip: '423,152 tokens.' },
  ];

  it.each(rows)('reads "$tip" and nothing else for $what', async ({ draw, tip }) => {
    const page = await regular(draw);

    expect(await workingsIn(page.root)).toEqual([tip]);
  });

  const none: { what: string; draw: (figures: Figures) => ReactElement }[] = [
    { what: 'dollars alone at a confirmed price', draw: dollars(CONFIRMED) },
    { what: 'a cost of an exact count at a confirmed price', draw: statement(CONFIRMED, 812) },
    { what: 'a token count that is not rounded', draw: count(812) },
  ];

  it.each(none)('is not there for $what', async ({ draw }) => {
    const page = await regular(draw);

    expect({ drawn: shownOn(page) !== '', triggers: triggersIn(page.root).length }).toEqual({ drawn: true, triggers: 0 });
  });
});

describe('opening and closing a tooltip', () => {
  async function trigger(): Promise<{ element: FakeElement; open: () => boolean; escape: () => void }> {
    const page = await regular(statement(RANGED));
    const [found] = triggersIn(page.root);
    const shownOnPage = page.root.ownerDocument;
    if (found === undefined || shownOnPage === null) throw new Error('the figure has no tooltip trigger');
    return { element: found.element, open: () => found.popover.matches(':popover-open'), escape: () => pressKey(shownOnPage, 'Escape') };
  }

  it('closes on Escape with keyboard focus on its trigger', async () => {
    const { element, open, escape } = await trigger();
    focusOnto(element);
    await settle();
    const focused = open();

    escape();
    await settle();

    expect({ focused, escaped: open() }).toEqual({ focused: true, escaped: false });
  });

  it('closes when the pointer leaves', async () => {
    const { element, open } = await trigger();
    pointerOnto(element);
    await settle();
    const hovered = open();

    pointerOff(element);
    await settle();

    expect({ hovered, left: open() }).toEqual({ hovered: true, left: false });
  });

  it('opens on a tap with no hover before it', async () => {
    const { element, open } = await trigger();

    clickOn(element);
    await settle();

    expect(open()).toBe(true);
  });
});

describe("a tooltip's styles", () => {
  const markup = (): string => renderToStaticMarkup(createElement(Tip, { tip: '423,152 tokens.', children: '423K tokens' }));

  const tagWith = (text: string, attribute: RegExp): string => [...text.matchAll(/<[a-zA-Z][\w-]*\b[^>]*>/g)].map((m) => m[0]).find((tag) => attribute.test(tag)) ?? '';

  it('hold it to 17.5rem', () => {
    const popover = elementOf(tagWith(markup(), /\spopover(?=[\s=>])/));
    const covering = rulesCovering(popover, () => true, unconditional, bothSheets);

    const widths = declared(covering, ['width', 'max-width', 'inline-size', 'max-inline-size']).map((value) => resolve(value, rootVars(unconditional)));
    expect(widths).toContainEqual(expect.stringMatching(/(?<![\d.])17\.5rem/));
  });

  // "The trigger flows inline and wraps like text": a button is laid out as one box even when it is displayed inline.
  it('let its trigger wrap like the text around it', () => {
    const text = markup();
    const id = attrOf(tagWith(text, /\spopover(?=[\s=>])/), 'id') ?? '';
    const trigger = elementOf(tagWith(text, new RegExp(`\\saria-describedby="${id}"`)));
    const covering = rulesCovering(trigger, undefined, unconditional, bothSheets);

    expect({
      found: trigger.tag !== '',
      button: trigger.tag === 'button',
      boxed: declared(covering, ['display']).filter((value) => value !== 'inline'),
      unwrapped: declared(covering, ['white-space', 'text-wrap', 'text-wrap-mode']).filter((value) => words(value).includes('nowrap')),
    }).toEqual({ found: true, button: false, boxed: [], unwrapped: [] });
  });
});

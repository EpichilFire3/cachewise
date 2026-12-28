import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReplayResult } from '../core/replay';
import { PolicyBars, type RankedBar } from '../ui/components/PolicyBars';
import { Replay } from '../ui/screens/Replay';
import { PolicyBarsChart } from '../ui/screens/ReplayCharts';
import { beyondFigure, hoverWorking, inMode, tableText, triggersIn, unread, unshown, workingsIn } from './chartTipsRig';
import { settle } from './detailsRig';
import { restoreStorage } from './displayModeRig';
import { elementsIn, type FakeElement, focusOnto } from './fakePage';
import { renderSeeded, withoutPopovers } from './screens';
import { NOW } from './shellFixtures';
import { said } from './statementText';
import { bothSheets, declared, elementAt, elementOf, firstOpenTag, openAncestors, ownRules, rulesCovering } from './theme';
import { costing, NAMES, replayed, responseOf, twoWrites, type ChoiceId } from './verdictFixtures';

// Spec e4 Behaviour 6, 7, 34 and 35: "Which policy is cheapest?" as ranked bars. A bar's place is read from its
// drawing: the spec says horizontal positions are shares of the chart's width, so a bar and a whisker are
// spans given in percent (a rect's x and width, a line's x1 and x2, or left and width in a style).

afterEach(() => {
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** Six choices at six costs against actual's $100 and 5,000,000 tokens written. Cheapest first: smart, all 1-hour, main, subagents, all 5-minute, fixed pings. */
const ranked = (): ReplayResult =>
  costing({
    all5m: { cost: 110, written: 6_000_000 },
    all1h: { cost: 90, written: 4_000_000 },
    fixedPings: { cost: 120, written: 7_000_000, pings: 9 },
    smartKeepWarm: { cost: 86, written: 4_500_000, pings: 4 },
    subagentsOn1h: { cost: 96, written: 4_800_000 },
    mainOn1h: { cost: 93, written: 4_200_000 },
  });

/** Every choice's signed difference as its table cell shows it (ticket #93 Behaviour 3), by hand from ranked(). */
const DIFFERENCES: { id: ChoiceId; difference: string }[] = [
  { id: 'smartKeepWarm', difference: '-$14' },
  { id: 'all1h', difference: '-$10' },
  { id: 'mainOn1h', difference: '-$7.00' },
  { id: 'subagentsOn1h', difference: '-$4.00' },
  { id: 'all5m', difference: '+$10' },
  { id: 'fixedPings', difference: '+$20' },
];

const NOTE = 'needs pings, which cachewise does not send';

const chartMarkup = (): string => withoutPopovers(renderToStaticMarkup(createElement(PolicyBarsChart, { replay: ranked() })));

/** Where each choice is first named. The main conversation's label ends the other settings row's, so that one is read first and blanked. */
function placesOf(text: string): Record<ChoiceId, number> {
  const blanked = text.replaceAll(NAMES.subagentsOn1h, '#'.repeat(NAMES.subagentsOn1h.length));
  const at = (id: ChoiceId): number => blanked.indexOf(NAMES[id]);
  return { all5m: at('all5m'), all1h: at('all1h'), fixedPings: at('fixedPings'), smartKeepWarm: at('smartKeepWarm'), mainOn1h: at('mainOn1h'), subagentsOn1h: text.indexOf(NAMES.subagentsOn1h) };
}

describe('the bars of a history', () => {
  it('are one per policy but actual and one per settings row, cheapest first', () => {
    const places = Object.entries(placesOf(said(chartMarkup())));

    expect(places.filter(([, at]) => at < 0)).toEqual([]);
    expect(places.sort(([, a], [, b]) => a - b).map(([id]) => id)).toEqual(['smartKeepWarm', 'all1h', 'mainOn1h', 'subagentsOn1h', 'all5m', 'fixedPings']);
  });

  it('run from a line marked what you did', () => {
    expect(said(chartMarkup())).toContain('what you did');
  });

  it('hold no bar for no caching', () => {
    expect(said(chartMarkup())).not.toContain('no caching');
  });

  // Ticket #93 Behaviour 3 allows the bare "+$1.02" only "in a table cell whose column header says the column is an
  // estimate". A bar is no such cell, so its figure has the tilde; the line leaves open how the bar says the direction.
  it.each(DIFFERENCES)('give $id, marked as an estimate, the difference $difference of its row in the Totals', ({ id, difference }) => {
    const screen = renderSeeded([[['replay'], responseOf(ranked())]], createElement(Replay), NOW);
    const rows = [...withoutPopovers(screen).matchAll(/<tr\b[\s\S]*?<\/tr>/g)].map((m) => said(m[0]));
    const [sign, word] = difference.startsWith('-') ? ['-', 'less'] : ['\\+', 'more'];
    const amount = difference.slice(1).replace(/[$.]/g, '\\$&');
    const text = said(chartMarkup());

    expect(text).toMatch(new RegExp(`(?:~${sign}${amount}|${sign}~${amount}|~${amount} ${word})(?![\\d,])`));
    expect(text).not.toMatch(new RegExp(`(?<!~)${sign}${amount}(?![\\d,])`));
    expect(rows.filter((row) => row.startsWith(NAMES[id]) && row.includes(difference))).toHaveLength(1);
  });

  it('say after the name of each ping policy, and of no other, that cachewise does not send pings', () => {
    const text = said(chartMarkup());

    expect(text.split(NOTE)).toHaveLength(3);
    expect(['smartKeepWarm', 'fixedPings'].filter((id) => !new RegExp(`${NAMES[id as ChoiceId].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^a-z$]*${NOTE}`).test(text))).toEqual([]);
  });

  const chartOf = (replay: ReplayResult) => async (): Promise<ReactElement> => createElement((await import('../ui/screens/ReplayCharts')).PolicyBarsChart, { replay });

  // Smart keep-warm runs $68.80 to $107.50 against $80 to $125: $11.20 and $17.50 less.
  it('give both ends of the range in the values table', async () => {
    expect(await inMode('accessible', chartOf(ranked()), (page) => unread(page.root, ['$11', '$18']))).toEqual([]);
  });

  it('show the range of the difference in a tooltip, and no price or checked date', async () => {
    const opened = await inMode('regular', chartOf(ranked()), (page) => workingsIn(page.root));

    expect({ range: opened.some((tip) => /\$11\b.*\$18\b/.test(tip ?? '')), beyond: beyondFigure(opened) }).toEqual({ range: true, beyond: [] });
  });

  // Ticket #93 Failure 4: a dollar estimate shown alone at a confirmed price has no tooltip.
  it('open no tooltip at a confirmed price', async () => {
    const opened = await inMode('regular', chartOf(replayed(twoWrites())), (page) => workingsIn(page.root));

    expect(opened.filter((tip) => tip !== null)).toEqual([]);
  });
});

const bar = (name: string, value: number, more: Partial<RankedBar> = {}): RankedBar => ({
  key: name,
  name,
  note: null,
  isOutline: false,
  text: `${name} difference`,
  value,
  low: value,
  high: value,
  rangeText: `${name} range`,
  full: `${name} in full`,
  tip: `${name} working`,
  ...more,
});

interface Span {
  from: number;
  to: number;
}

/** The value of the property in the tag, as an attribute or in its style, when it is a share of the width. */
function share(tag: string, name: string): number | null {
  const found = new RegExp(`(?:\\s${name}="|[";\\s]${name}:\\s*)(-?[\\d.]+)%`).exec(tag);
  return found === null ? null : Number(found[1]);
}

/** The horizontal spans the markup draws, longest first; one as wide as the chart is a track or a hit area, not a mark. */
function spansIn(markup: string): Span[] {
  const tags = markup.match(/<[a-zA-Z][\w-]*\b[^>]*>/g) ?? [];
  const spans = tags.flatMap((tag): Span[] => {
    const [x1, x2] = [share(tag, 'x1'), share(tag, 'x2')];
    if (x1 !== null && x2 !== null) return [{ from: Math.min(x1, x2), to: Math.max(x1, x2) }];
    const [x, width] = [share(tag, 'x') ?? share(tag, 'left'), share(tag, 'width')];
    return x === null || width === null ? [] : [{ from: x, to: x + width }];
  });
  return spans.filter((s) => s.to > s.from && s.to - s.from < 99).sort((a, b) => b.to - b.from - (a.to - a.from));
}

/** Each bar's part of the drawing: from its own name to the next bar's. */
function partsOf(bars: RankedBar[]): string[] {
  const markup = withoutPopovers(renderToStaticMarkup(createElement(PolicyBars, { title: 'Bars qx', bars })));
  const starts = bars.map((b) => markup.indexOf(b.name));
  return starts.map((start, k) => markup.slice(start, starts[k + 1] ?? markup.length));
}

/** The one span of a bar with no whisker. */
function barSpan(part: string | undefined): Span {
  const [span] = spansIn(part ?? '');
  if (span === undefined) throw new Error('the bar draws no span given in percent');
  return span;
}

const lengthOf = (span: Span): number => span.to - span.from;

describe('a bar', () => {
  it('runs left of the centre line for less and right of it for more', () => {
    const [less, more] = partsOf([bar('alpha qx', -10), bar('beta qx', 10)]).map(barSpan);

    expect(less?.to).toBeCloseTo(more?.from ?? Number.NaN, 1);
  });

  it('is as long as its difference', () => {
    const [ten, five] = partsOf([bar('alpha qx', -10), bar('beta qx', 5)]).map(barSpan);

    expect(lengthOf(ten ?? { from: 0, to: 0 }) / lengthOf(five ?? { from: 0, to: 0 })).toBeCloseTo(2, 1);
  });

  // The bar ends 14 left of the centre; the whisker spans 11.2 to 17.5 left of it, 6.3 long.
  it('has a whisker from the low end to the high end of its range', () => {
    const bars = [bar('alpha qx', -14, { low: -17.5, high: -11.2 }), bar('beta qx', 14)];
    const [withRange, plain] = partsOf(bars);
    const reference = barSpan(plain);
    const dollar = lengthOf(reference) / 14;
    const centre = reference.from;

    expect(spansIn(withRange ?? '')).toContainEqual({ from: expect.closeTo(centre - 17.5 * dollar, 1), to: expect.closeTo(centre - 11.2 * dollar, 1) });
  });

  it('has no whisker when its range has one end', () => {
    const [plain] = partsOf([bar('alpha qx', -14), bar('beta qx', 14)]);

    const spans = spansIn(plain ?? '');

    expect(new Set(spans.map((s) => `${s.from.toFixed(1)} ${s.to.toFixed(1)}`)).size).toBe(1);
  });

  it('is drawn another way when it is an outline', () => {
    const [filled] = partsOf([bar('alpha qx', -14)]);
    const [outline] = partsOf([bar('alpha qx', -14, { isOutline: true })]);

    expect(outline).not.toBe(filled);
  });
});

/** How wide the element's own attributes draw it, in whatever unit they use; 0 when they give no width. */
function widthOf(element: FakeElement): number {
  const read = (name: string): number => Number.parseFloat(element.getAttribute(name) ?? '0');
  return Math.max(read('width'), Math.abs(read('x2') - read('x1')));
}

describe('the tips of the marks', () => {
  const bars = [bar('alpha qx', -14, { low: -17.5, high: -11.2 }), bar('beta qx', 5)];
  const chart = async (): Promise<ReactElement> => createElement((await import('../ui/components/PolicyBars')).PolicyBars, { title: 'Bars qx', bars });
  const WORKINGS = ['alpha qx working', 'beta qx working'];
  const IN_FULL = ['alpha qx in full', 'beta qx in full'];

  it('open on hover in Regular', async () => {
    expect(await inMode('regular', chart, async (page) => unshown(await workingsIn(page.root), WORKINGS))).toEqual([]);
  });

  it('open on focus in Regular', async () => {
    const opened = await inMode('regular', chart, async (page) => {
      const texts: (string | null)[] = [];
      for (const { element, popover } of triggersIn(page.root)) {
        focusOnto(element);
        await settle();
        texts.push(popover.matches(':popover-open') ? popover.textContent : null);
      }
      return texts;
    });

    expect(unshown(opened, WORKINGS)).toEqual([]);
  });

  // A shape with no width has no interior for a pointer to be over, which the fake page does not know.
  it('open from a shape with a width when the difference is exactly $0', async () => {
    const level = async (): Promise<ReactElement> => createElement((await import('../ui/components/PolicyBars')).PolicyBars, { title: 'Bars qx', bars: [bar('alpha qx', 0), bar('beta qx', 10)] });

    const widths = await inMode('regular', level, async (page) => {
      const found: number[] = [];
      for (const trigger of triggersIn(page.root)) {
        if ((await hoverWorking(trigger))?.includes('alpha qx working') === true) found.push(...elementsIn(trigger.element).map(widthOf));
      }
      return found;
    });

    expect(Math.max(0, ...widths)).toBeGreaterThan(0);
  });

  // An unfilled shape takes the pointer on its stroke alone unless pointer-events says all.
  it('open from the interior of an outlined bar', () => {
    const markup = renderToStaticMarkup(createElement(PolicyBars, { title: 'Bars qx', bars: [bar('alpha qx', -14, { isOutline: true })] }));
    const outlined = (markup.match(/<[a-zA-Z][\w-]*\b[^>]*>/g) ?? []).map(elementOf).filter((el) => ['bar', 'outline'].every((cls) => el.classes.includes(cls)));

    expect(outlined.map((el) => declared(ownRules(el, 'outline'), ['pointer-events']))).toEqual([['all']]);
  });

  it('give way to the differences in full in the values table in Accessible', async () => {
    const found = await inMode('accessible', chart, (page) => ({ missing: unread(page.root, IN_FULL), table: tableText(page.root).length > 0, triggers: triggersIn(page.root).length }));

    expect(found).toEqual({ missing: [], table: true, triggers: 0 });
  });
});

describe('the bars in a panel 390 wide', () => {
  /** Every drawing with a mark placed as a share of its width, with the elements around it. */
  function drawings(): { tag: string; around: string[] }[] {
    const markup = chartMarkup();
    return [...markup.matchAll(/<svg\b/g)]
      .map((m) => ({ drawing: elementAt(markup, m.index ?? 0), around: openAncestors(markup, m.index ?? 0).flatMap((e) => e.classes) }))
      .filter(({ drawing }) => spansIn(drawing).length > 0)
      .map(({ drawing, around }) => ({ tag: firstOpenTag(drawing), around }));
  }

  it('sit in no wrapper that scrolls sideways', () => {
    const found = drawings();

    expect({ drawn: found.length > 0, scrolling: found.filter(({ around }) => around.includes('scroll')).length }).toEqual({ drawn: true, scrolling: 0 });
  });

  it('have no least width', () => {
    const least = drawings().map(({ tag }) => declared(rulesCovering(elementOf(tag), undefined, undefined, bothSheets), ['min-width', 'min-inline-size']).filter((value) => !/^(?:0(?:px|rem)?|auto)$/.test(value)));

    expect({ drawn: least.length > 0, least: least.flat() }).toEqual({ drawn: true, least: [] });
  });

  // A viewBox scales everything in the drawing, its text too, to the width it is given.
  it('keep their text at its normal size, unscaled', () => {
    const found = drawings();

    expect({ drawn: found.length > 0, scaled: found.filter(({ tag }) => /\sviewBox=/i.test(tag)).length }).toEqual({ drawn: true, scaled: 0 });
  });
});

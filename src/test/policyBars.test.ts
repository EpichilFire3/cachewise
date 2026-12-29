import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReplayResult } from '../core/replay';
import { PolicyBars, type RankedBar } from '../ui/components/PolicyBars';
import { Replay } from '../ui/screens/Replay';
import { beyondFigure, hoverWorking, inMode, tableText, triggersIn, unread, unshown, workingsIn } from './chartTipsRig';
import { settle } from './detailsRig';
import { restoreStorage } from './displayModeRig';
import { elementsIn, type FakeElement, focusOnto } from './fakePage';
import { OPTION_NAMES } from './replayFixtures';
import { renderSeeded, withoutPopovers } from './screens';
import { NOW } from './shellFixtures';
import { said, tableHeaded } from './statementText';
import { bothSheets, declared, elementAt, elementOf, firstOpenTag, openAncestors, rulesCovering } from './theme';
import { withBreaks } from './timeAxisRig';
import { costing, responseOf, sectionUnder } from './verdictFixtures';

// Spec Behaviour 56: "Which setting is cheapest?" shows ranked bars and a table of the options the person can turn on
// today, and "The bars have no whiskers". With spec e4 Behaviour 6, 34 and 35 for how a bar is placed and read. A bar's
// place is read from its drawing: horizontal positions are shares of the chart's width, so a bar is a span given in
// percent (a rect's x and width, a line's x1 and x2, or left and width in a style). Text is lower case.

afterEach(() => {
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const HEADING = 'which setting is cheapest?';

type OptionId = keyof typeof OPTION_NAMES;

/** Three options at three costs against actual's $100. Cheapest first: everything, main chat, helpers. Both ping policies cost more than actual, so nothing speaks of what pings would have saved. */
const ranked = (): ReplayResult =>
  withBreaks(
    costing({
      all5m: { cost: 110, written: 6_000_000 },
      all1h: { cost: 90, written: 4_000_000 },
      fixedPings: { cost: 120, written: 7_000_000, pings: 9 },
      smartKeepWarm: { cost: 115, written: 4_500_000, pings: 4 },
      subagentsOn1h: { cost: 96, written: 4_800_000 },
      mainOn1h: { cost: 93, written: 4_200_000 },
    }),
  );

/** Every option's signed difference as its table cell shows it (ticket #93 Behaviour 3), by hand from ranked(). */
const DIFFERENCES: { id: OptionId; difference: string }[] = [
  { id: 'all1h', difference: '-$10' },
  { id: 'mainOn1h', difference: '-$7.00' },
  { id: 'subagentsOn1h', difference: '-$4.00' },
];

const sectionMarkup = (): string => sectionUnder(renderSeeded([[['replay'], responseOf(ranked())]], createElement(Replay), NOW), HEADING);

/** The part of the section with the bars: what stands before the table. */
const barsMarkup = (): string => sectionMarkup().split('<table')[0] ?? '';

const optionRows = (): string[][] => tableHeaded(sectionMarkup(), /^vs you$/).rows;

describe('the bars of a history', () => {
  it('are one per option a person can turn on, cheapest first', () => {
    const text = said(barsMarkup());
    const places = Object.entries(OPTION_NAMES).map(([id, name]) => ({ id, at: text.indexOf(name) }));

    expect(places.filter(({ at }) => at < 0)).toEqual([]);
    expect(places.sort((a, b) => a.at - b.at).map(({ id }) => id)).toEqual(['all1h', 'mainOn1h', 'subagentsOn1h']);
  });

  // The older labels, and the ping policies, are no option's name.
  it('name no ping policy and no caching', () => {
    expect(said(barsMarkup())).not.toMatch(/keep-warm|fixed pings|no caching/);
  });

  // Ticket #93 Behaviour 3 allows the bare "+$1.02" only "in a table cell whose column header says the column is an
  // estimate". A bar is no such cell, so its figure has the tilde; the line leaves open how the bar says the direction.
  it.each(DIFFERENCES)('give $id, marked as an estimate, the difference $difference of its row in the table', ({ id, difference }) => {
    const amount = difference.slice(1).replace(/[$.]/g, '\\$&');

    expect(said(barsMarkup())).toMatch(new RegExp(`(?:~-${amount}|-~${amount}|~${amount} less)(?![\\d,])`));
    expect(optionRows().filter((row) => row[0]?.startsWith(OPTION_NAMES[id]) && row.at(-1)?.includes(difference))).toHaveLength(1);
  });

  // Every cost of costing() has a range, 0.8 to 1.25 of its point, so a whisker would have one to span.
  it('have no whiskers', () => {
    const markup = barsMarkup();
    const drawings = [...markup.matchAll(/<svg\b/g)].map((m) => spansIn(elementAt(markup, m.index ?? 0))).filter((spans) => spans.length > 0);

    expect(drawings.map((spans) => new Set(spans.map((s) => `${s.from.toFixed(1)} ${s.to.toFixed(1)}`)).size)).toEqual([1, 1, 1]);
  });

  const screen = async (): Promise<ReactElement> => createElement((await import('../ui/screens/Replay')).Replay);

  // The everything option runs $72 to $112.50 against $80 to $125: $8.00 and $12.50 less.
  it('give both ends of the range in the values table in Accessible', async () => {
    expect(await inMode('accessible', screen, (page) => unread(page.root, ['$8.00', '$13']), [[['replay'], responseOf(ranked())]])).toEqual([]);
  });

  it('show the range of the difference in a tooltip, and no price or checked date', async () => {
    const opened = await inMode('regular', screen, (page) => workingsIn(page.root), [[['replay'], responseOf(ranked())]]);

    expect({ range: opened.some((tip) => /\$8\.00\b.*\$13\b/.test(tip ?? '')), beyond: beyondFigure(opened) }).toEqual({ range: true, beyond: [] });
  });
});

const bar = (name: string, value: number, more: Partial<RankedBar> = {}): RankedBar => ({
  key: name,
  name,
  text: `${name} difference`,
  value,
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

/** The one span of a bar. */
function barSpan(part: string | undefined): Span {
  const [span] = spansIn(part ?? '');
  if (span === undefined) throw new Error('the bar draws no span given in percent');
  return span;
}

const lengthOf = (span: Span): number => span.to - span.from;

describe('a bar', () => {
  // Behaviour 96: "a saving runs to the right", and an option that costs more runs to the left. The two meet at the centre line.
  it('runs right of the centre line for less and left of it for more', () => {
    const [less, more] = partsOf([bar('alpha qx', -10), bar('beta qx', 10)]).map(barSpan);

    expect(less?.from).toBeCloseTo(more?.to ?? Number.NaN, 1);
  });

  it('is as long as its difference', () => {
    const [ten, five] = partsOf([bar('alpha qx', -10), bar('beta qx', 5)]).map(barSpan);

    expect(lengthOf(ten ?? { from: 0, to: 0 }) / lengthOf(five ?? { from: 0, to: 0 })).toBeCloseTo(2, 1);
  });
});

/** How wide the element's own attributes draw it, in whatever unit they use; 0 when they give no width. */
function widthOf(element: FakeElement): number {
  const read = (name: string): number => Number.parseFloat(element.getAttribute(name) ?? '0');
  return Math.max(read('width'), Math.abs(read('x2') - read('x1')));
}

describe('the tips of the marks', () => {
  const bars = [bar('alpha qx', -14), bar('beta qx', 5)];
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

  // Ticket #93 Failure 4: a dollar estimate shown alone at a confirmed price has no tooltip; its tip is empty.
  it('do not open when the range has one end', async () => {
    const level = async (): Promise<ReactElement> => createElement((await import('../ui/components/PolicyBars')).PolicyBars, { title: 'Bars qx', bars: [bar('alpha qx', -14, { tip: '' })] });

    const opened = await inMode('regular', level, (page) => workingsIn(page.root));

    expect(opened.filter((tip) => tip !== null)).toEqual([]);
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

  it('give way to the differences in full in the values table in Accessible', async () => {
    const found = await inMode('accessible', chart, (page) => ({ missing: unread(page.root, IN_FULL), table: tableText(page.root).length > 0, triggers: triggersIn(page.root).length }));

    expect(found).toEqual({ missing: [], table: true, triggers: 0 });
  });
});

describe('the bars in a panel 390 wide', () => {
  /** Every drawing with a mark placed as a share of its width, with the elements around it. */
  function drawings(): { tag: string; around: string[] }[] {
    const markup = withoutPopovers(renderToStaticMarkup(createElement(PolicyBars, { title: 'Bars qx', bars: [bar('alpha qx', -14), bar('beta qx', 5)] })));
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

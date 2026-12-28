import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Break } from '../core/breaks';
import { BreakDots } from '../ui/components/BreakDots';
import { type AxisDot, type DotKind, DotLegend, layoutDots } from '../ui/components/TimeAxis';
import { ZoneStrip, type ZoneBar } from '../ui/components/ZoneStrip';
import { AXIS_TICKS, axisShare, breakShare, LEVEL_PX, OVER_LABEL, SLOTS, stackDots, UNDER_LABEL } from '../ui/lib/timeAxis';
import { OutlastChart } from '../ui/screens/ReplayCharts';
import { inMode, triggersIn } from './chartTipsRig';
import { settle } from './detailsRig';
import { restoreStorage } from './displayModeRig';
import { elementsIn, focusOnto, pressKey } from './fakePage';
import { times } from './replayFixtures';
import { said } from './statementText';
import { brk, dot, drawingStart, fillsAt, shapesAt, standingAt } from './timeAxisRig';

// Spec e4-replay-and-session-pages Behaviour 11, 17, 18 and 34: the time axis the zones and the breaks share,
// "logarithmic from 1 minute to 8 hours, ticks at 1, 5, 15, 60 and 240 minutes, and a labelled slot at each end for
// breaks under 1 minute and over 8 hours", and the dots on it. Positions are shares of the chart's width.

afterEach(() => {
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const ZONES: ZoneBar[] = [
  { key: 'z1', action: 'nothing', number: 1, name: 'Nothing', fromMin: 0, toMin: 60, cost: 'cost z1', text: 'zone one' },
  { key: 'z2', action: 'cold', number: 2, name: 'Cold', fromMin: 60, toMin: 480, cost: 'cost z2', text: 'zone two' },
];

const breakDots = (dots: AxisDot[], busyCold = 0): string => renderToStaticMarkup(createElement(BreakDots, { title: 'Breaks', dots, busyCold }));

describe('the time axis', () => {
  // ln(minutes) / ln(480), the axis running from 1 minute to 480.
  const places: { minutes: number; along: number }[] = [
    { minutes: 1, along: 0 },
    { minutes: 5, along: 0.2607 },
    { minutes: 60, along: 0.6632 },
    { minutes: 240, along: 0.8877 },
    { minutes: 480, along: 1 },
  ];

  it.each(places)('puts $minutes minutes at its share of a logarithmic axis', ({ minutes, along }) => {
    expect((axisShare(minutes) - SLOTS.under.to) / (SLOTS.over.from - SLOTS.under.to)).toBeCloseTo(along, 3);
  });

  const breaks: { minutes: number; place: string }[] = [
    { minutes: 0, place: 'under' },
    { minutes: 0.99, place: 'under' },
    { minutes: 1, place: 'axis' },
    { minutes: 480, place: 'axis' },
    { minutes: 480.1, place: 'over' },
    { minutes: 6_000, place: 'over' },
  ];

  it.each(breaks)('puts a break of $minutes minutes in its place, $place', ({ minutes, place }) => {
    const at = breakShare(minutes);

    const inside = { under: at > SLOTS.under.from && at < SLOTS.under.to, axis: at >= SLOTS.under.to && at <= SLOTS.over.from, over: at > SLOTS.over.from && at < SLOTS.over.to };
    expect(Object.entries(inside).filter(([, holds]) => holds).map(([name]) => name)).toEqual([place]);
  });

  const charts: { name: string; markup: () => string }[] = [
    { name: 'break dots', markup: () => breakDots([dot('a', 10)]) },
    { name: 'zone strip', markup: () => renderToStaticMarkup(createElement(ZoneStrip, { title: 'Zones', zones: ZONES, dots: [], busyCold: 0 })) },
  ];

  it.each(charts)('draws the five ticks and labels both slots on the $name', ({ markup }) => {
    // A label is the whole text of its element: "5 min" is not read out of "15 min".
    const written = [...markup().matchAll(/>([^<]+)</g)].map((m) => m[1] ?? '');

    expect({
      ticks: AXIS_TICKS.filter((tick) => written.includes(tick.label)).map((tick) => tick.minutes),
      slots: [UNDER_LABEL, OVER_LABEL].filter((label) => written.includes(label)),
    }).toEqual({ ticks: [1, 5, 15, 60, 240], slots: ['under 1 min', 'over 8 h'] });
  });

  // Each of the five ticks is drawn the same way, so a rule is what stands at its length besides the tick.
  it('draws a rule at 5 minutes and at 1 hour', () => {
    const markup = breakDots([dot('a', 2)]);

    const standing = (minutes: number): number => standingAt(markup, axisShare(minutes));
    expect({ five: standing(5) > standing(15), hour: standing(60) > standing(240) }).toEqual({ five: true, hour: true });
  });
});

describe('the stack of dots', () => {
  const dotsOf = (minutes: number[], kind: DotKind = 'warm'): AxisDot[] => minutes.map((m, k) => dot(`d${k}`, m, kind));

  // Spec e4 Behaviour 17: "no dot covers another"; Behaviour 35: the chart fits its panel at any width. A 390 px
  // viewport leaves a chart about 300 px wide. A cold diamond is about 9.6 px across and a busy square, with its 2 px
  // stroke, about 8.8 px; both shrink with the scale once the stack passes 12 rows, as the rows do.
  const CHART_PX = 300;
  const DIAMOND_PX = 9.6;
  const SQUARE_PX = 8.8;

  const histories: { what: string; minutes: number[]; kind: DotKind; shape: number }[] = [
    { what: '30 cold breaks of one length', minutes: times(30, 10), kind: 'cold', shape: DIAMOND_PX },
    { what: '40 cold breaks half a minute apart', minutes: Array.from({ length: 40 }, (_, k) => 10 + k / 2), kind: 'cold', shape: DIAMOND_PX },
    { what: '5 cold breaks in each slot', minutes: [...times(5, 0.5), ...times(5, 600)], kind: 'cold', shape: DIAMOND_PX },
    { what: '30 busy breaks of one length', minutes: times(30, 10), kind: 'busy', shape: SQUARE_PX },
    { what: '24 busy breaks of one length, drawn at half size', minutes: times(24, 10), kind: 'busy', shape: SQUARE_PX },
    { what: '40 busy breaks half a minute apart', minutes: Array.from({ length: 40 }, (_, k) => 10 + k / 2), kind: 'busy', shape: SQUARE_PX },
  ];

  it.each(histories)('covers no dot with another for $what', ({ minutes, kind, shape }) => {
    const { dots, scale } = layoutDots(dotsOf(minutes, kind));

    const covering = dots.flatMap((a, i) =>
      dots
        .slice(i + 1)
        .filter((b) => (Math.abs(a.share - b.share) / 100) * CHART_PX < shape * scale && Math.abs(a.level - b.level) * LEVEL_PX * scale < shape * scale),
    );
    expect({ dots: dots.length, covering: covering.length }).toEqual({ dots: minutes.length, covering: 0 });
  });

  const scales: { levels: number; scale: number }[] = [
    { levels: 1, scale: 1 },
    { levels: 12, scale: 1 },
    { levels: 13, scale: 12 / 13 },
    { levels: 24, scale: 0.5 },
  ];

  it.each(scales)('draws $levels levels at their scale', ({ levels, scale }) => {
    const layout = layoutDots(dotsOf(times(levels, 10)));

    expect({ levels: new Set(layout.dots.map((d) => d.level)).size, scale: layout.scale }).toEqual({ levels, scale: expect.closeTo(scale, 6) });
  });

  it('grows no taller past 12 levels', () => {
    const twelve = layoutDots(dotsOf(times(12, 10))).height;

    expect(layoutDots(dotsOf(times(60, 10))).height).toBeCloseTo(twelve, 6);
  });

  // The rule of stackDots: in rising share, each dot takes the lowest row it clears, where a dot clears a row when its share
  // is at least 3.5 past that row's last dot. Levels come back in the order the shares came in; equal shares keep it.
  // [20, 10, 14, 10]: 10 (index 1) row 0; 10 (index 3) row 1; 14 row 0, row 1 clear too; 20 clears rows 0 (last 14) and 1
  // (last 10) and takes row 0, the lowest, though row 1 cleared first.
  // Four at 10 take rows 0 to 3; the three at 20 clear all four and take rows 0, 1 and 2, lowest first.
  const rules: { what: string; shares: number[]; levels: number[] }[] = [
    { what: 'the lowest cleared row, not the first to clear', shares: [20, 10, 14, 10], levels: [0, 0, 0, 1] },
    { what: 'the lowest of four cleared rows, three times over', shares: [10, 10, 10, 10, 20, 20, 20], levels: [0, 1, 2, 3, 0, 1, 2] },
  ];

  it.each(rules)('puts each dot on the lowest row it clears: $what', ({ shares, levels }) => {
    expect(stackDots(shares).levels).toEqual(levels);
  });
});

describe('the kinds of dot', () => {
  const KINDS: DotKind[] = ['warm', 'cold', 'busy'];
  const alone = KINDS.map((kind) => breakDots([dot('a', 10, kind)]));

  it('gives the three kinds of dot three shapes', () => {
    expect(new Set(alone.map((markup) => shapesAt(markup, drawingStart(markup)))).size).toBe(3);
  });

  it('gives the three kinds of dot three fills', () => {
    expect(new Set(alone.map((markup) => fillsAt(markup, drawingStart(markup)))).size).toBe(3);
  });

  it('draws a busy break that came back cold as a busy one', () => {
    const shapes = (patch: Partial<Break>): string => {
      const markup = renderToStaticMarkup(createElement(OutlastChart, { breaks: [brk(10, patch)] }));
      return shapesAt(markup, drawingStart(markup));
    };
    const cold = { isColdReturn: true, tokens: 40_000 };

    const drawn = shapes({ busy: true, ...cold });

    expect({ asBusy: drawn === shapes({ busy: true }), asCold: drawn === shapes(cold) }).toEqual({ asBusy: true, asCold: false });
  });
});

describe('the legend', () => {
  const legend = (dots: AxisDot[], busyCold: number): string => said(renderToStaticMarkup(createElement(DotLegend, { dots, busyCold })));

  const single: { kind: DotKind; others: DotKind[] }[] = [
    { kind: 'warm', others: ['cold', 'busy'] },
    { kind: 'cold', others: ['warm', 'busy'] },
    { kind: 'busy', others: ['warm'] },
  ];

  it.each(single)('lists only the kind drawn for $kind dots', ({ kind, others }) => {
    const text = legend([dot('a', 10, kind), dot('b', 20, kind)], 0);

    expect({ own: text.includes(kind), others: others.filter((other) => new RegExp(`\\b${other}\\b`).test(text)) }).toEqual({ own: true, others: [] });
  });

  it('says how many busy breaks came back cold', () => {
    const text = legend([dot('a', 10, 'busy'), dot('b', 20, 'busy'), dot('c', 30, 'busy')], 2);

    expect(text).toMatch(/busy[\s\S]*\b(?:2|two)\b[\s\S]*\bcold\b/);
  });
});

describe('the marks by keyboard', () => {
  const dots = [dot('a', 3), dot('b', 10, 'cold'), dot('c', 10, 'busy'), dot('d', 600)];
  const charts: { name: string; build: () => Promise<ReactElement> }[] = [
    { name: 'break dots', build: async () => createElement((await import('../ui/components/BreakDots')).BreakDots, { title: 'Breaks', dots, busyCold: 0 }) },
    { name: 'zone strip', build: async () => createElement((await import('../ui/components/ZoneStrip')).ZoneStrip, { title: 'Zones', zones: ZONES, dots, busyCold: 0 }) },
  ];

  // Ticket #93 Behaviour 6: "a figure with neither has no tooltip". A mark shows no rounded figure, so it has a name and
  // the arrow keys and no popover. Each mark but the last is focused, last first, and the right arrow pressed on it.
  it.each(charts)('names every mark, moves between them by arrow key and opens no tooltip on the $name', async ({ build }) => {
    const found = await inMode('regular', build, async (page) => {
      const marks = elementsIn(page.root).filter((element) => element.hasAttribute('data-tip'));
      const labels = marks.map((mark) => mark.getAttribute('aria-label') ?? '');
      const reached = new Set<unknown>();
      for (const mark of marks.slice(0, -1).reverse()) {
        const shownOn = mark.ownerDocument;
        if (shownOn === null) throw new Error('the mark is not on a page');
        focusOnto(mark);
        await settle();
        pressKey(shownOn, 'ArrowRight');
        await settle();
        const now = marks.find((other) => other === shownOn.activeElement);
        if (now !== undefined && now !== mark) reached.add(now);
      }
      return {
        dots: labels.filter((label) => label.includes('qx')).length,
        unnamed: labels.filter((label) => label.trim() === '').length,
        unreached: marks.length - 1 - reached.size,
        described: marks.filter((mark) => mark.hasAttribute('aria-describedby')).length,
        tooltips: triggersIn(page.root).length,
      };
    });

    expect(found).toEqual({ dots: dots.length, unnamed: 0, unreached: 0, described: 0, tooltips: 0 });
  });
});

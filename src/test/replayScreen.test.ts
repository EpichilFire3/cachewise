import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Break } from '../core/breaks';
import type { Charts, MedianPrefix } from '../core/replayCharts';
import { LineChart } from '../ui/components/LineChart';
import type { AxisDot } from '../ui/components/TimeAxis';
import { CumulativeChart, OutlastChart } from '../ui/screens/ReplayCharts';
import { NoCachingSentence } from '../ui/screens/ReplaySentences';
import { inMode, someWorkingHolds, unshown, workingsIn } from './chartTipsRig';
import { restoreStorage } from './displayModeRig';
import { T0 } from './jsonl';
import { chartsOf, MIN, nonBusyGaps, PREFIX, replay } from './replayFixtures';
import { said } from './statementText';

// Spec Behaviour 21 and 18: the Replay screen draws a cumulative line per policy ("No chart draws no
// caching", ticket #71 Behaviour 8: a sentence states it) and the value of the next ping with its zero line.
// Spec e4 Behaviour 12 and 17: it draws the zones, each "a stretch of gap lengths with one cheapest action",
// from 0 to 8 hours, and "one dot per break, busy ones included, on the shared time axis". Spec 12: every displayed number has its inputs shown, among them the
// price file's checked date. Behaviour 16: "In Regular, a figure's working ... open[s] in a popover ...
// A popover opens on pointer hover and on keyboard focus of its trigger"; the ruling for charts: in
// Regular every chart point's working opens in a popover on the point, and in Accessible the Chart
// values table stays printed under each chart (ChartValues, one row per bar, point or marker). A hover is
// read from the chart's popover in Regular on the fake page of displayModeRig.ts; a row count from the
// table in Accessible.

afterEach(() => {
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** The rows of every table in the markup: a chart's values, one per bar, point or marker. */
function rows(markup: string): number {
  return (markup.match(/<tr\b/g) ?? []).length;
}

/** The marks in the markup: the elements ChartTips gives a tip. */
function marks(markup: string): number {
  return (markup.match(/\sdata-tip="/g) ?? []).length;
}

/** A break that ended after so many minutes; a cold return reads PREFIX tokens again. */
function brk(minutes: number, patch: Partial<Break> = {}): Break {
  return { end: T0 + 600 * MIN + minutes * MIN, durationMs: minutes * MIN, busy: false, isColdReturn: false, tokens: 0, session: 'sess-1', ...patch };
}

const WARM = brk(3);
const COLD = brk(10, { isColdReturn: true, tokens: PREFIX });
const BUSY = brk(20, { busy: true });

const outlast = (breaks: Break[]): string => renderToStaticMarkup(createElement(OutlastChart, { breaks }));

/** The zones chart over the charts and the breaks, built after the mode is in storage. */
function zones(charts: Charts, breaks: Break[], median: MedianPrefix): () => Promise<ReactElement> {
  return async () => createElement((await import('../ui/screens/ReplayCharts')).ZonesChart, { charts, breaks, median });
}

/** The table rows of the tree in Accessible. */
const accessibleRows = (build: () => Promise<ReactElement>): Promise<number> => inMode('accessible', build, (page) => rows(page.markup()));

/** Whether a hover of some element of the tree opens a working holding the text, in Regular. */
const regularHoverHolds = (build: () => Promise<ReactElement>, text: string): Promise<boolean> =>
  inMode('regular', build, (page) => someWorkingHolds(page.root, text));

/** The texts no hover of an element of the tree opens in a popover, in Regular. */
const regularUnshown = (build: () => Promise<ReactElement>, texts: string[]): Promise<string[]> =>
  inMode('regular', build, async (page) => unshown(await workingsIn(page.root), texts));

describe('Replay charts markup', () => {
  it('draws a cumulative line for every policy', () => {
    const result = replay();

    const markup = renderToStaticMarkup(createElement(CumulativeChart, { replay: result }));

    expect(result.policies.filter((p) => !markup.includes(p.label)).map((p) => p.id)).toEqual([]);
  });

  it('draws no no-caching line on the cumulative chart', () => {
    const markup = renderToStaticMarkup(createElement(CumulativeChart, { replay: replay() }));

    expect({ drawn: markup.includes('<svg'), noCaching: markup.toLowerCase().includes('no caching') }).toEqual({ drawn: true, noCaching: false });
  });

  // 100,000 prompt tokens in each of the two requests, all at $1 per million input: 0.2.
  it('states what the same requests would have cost with no caching', () => {
    const text = said(renderToStaticMarkup(createElement(NoCachingSentence, { replay: replay() })));

    expect(text).toContain('no caching');
    expect(text).toMatch(/(?:200,000|200\.0k) tokens[^$]*\$0\.20(?:00)?(?!\d)/);
  });

  it('draws one dot per break that was not busy on the outlast chart', () => {
    expect(marks(outlast([WARM, COLD, BUSY])) - marks(outlast([BUSY]))).toBe(2);
  });

  it('draws a dot for a busy break on the outlast chart besides the others, and names it busy', () => {
    const markup = outlast([WARM, COLD, BUSY]);

    expect(marks(markup) - marks(outlast([WARM, COLD]))).toBe(1);
    expect(said(markup).replaceAll('non-busy', '')).toContain('busy');
  });

  it('marks the breaks on the zones chart, one hover per break', async () => {
    const { charts, median } = chartsOf(nonBusyGaps());

    const unmarked = await accessibleRows(zones(charts, [], median));
    const marked = await accessibleRows(zones(charts, [brk(10), brk(60), brk(200)], median));

    expect(marked - unmarked).toBeGreaterThanOrEqual(3);
  });

  // At the median prefix of PREFIX the zones end at 5 minutes, 1 hour and 8 hours (replayCharts.test.ts).
  it('draws the zones out to 8 hours, not only the first hour', async () => {
    const { charts, median } = chartsOf(nonBusyGaps());
    const beyondFirstHour = charts.zones.filter((zone) => zone.toMin > 60).length;

    const full = await accessibleRows(zones(charts, [], median));
    const firstHour = await accessibleRows(zones({ ...charts, zones: charts.zones.filter((zone) => zone.toMin <= 60) }, [], median));

    expect(charts.zones[0]?.fromMin).toBe(0);
    expect(charts.zones.at(-1)?.toMin).toBe(480);
    expect(beyondFirstHour).toBeGreaterThan(0);
    expect(full - firstHour).toBeGreaterThanOrEqual(beyondFirstHour);
  });

  it("shows the price file's checked date in a hover on the cumulative chart", async () => {
    const cumulative = async (): Promise<ReactElement> => createElement((await import('../ui/screens/ReplayCharts')).CumulativeChart, { replay: replay() });

    expect(await regularHoverHolds(cumulative, '2026-11-30')).toBe(true);
  });

  it("shows the price file's checked date in a hover on the zones chart", async () => {
    const { charts, median } = chartsOf(nonBusyGaps());

    expect(await regularHoverHolds(zones(charts, [], median), '2026-11-30')).toBe(true);
  });

  it("shows the price file's checked date in a hover on the next-ping chart", async () => {
    const { charts, median } = chartsOf(nonBusyGaps());
    const nextPing = async (): Promise<ReactElement> => createElement((await import('../ui/screens/ReplayCharts')).NextPingChart, { charts, median });

    expect(charts.nextPing.length).toBeGreaterThan(0);
    expect(await regularHoverHolds(nextPing, '2026-11-30')).toBe(true);
  });
});

describe('Chart primitives markup', () => {
  const series = [
    {
      id: 's1',
      label: 'Series one',
      points: [
        { x: 0, y: -1, tip: 'POINT-TIP-A' },
        { x: 10, y: 2, tip: 'POINT-TIP-B' },
      ],
    },
  ];
  const formatX = (x: number) => `${x} min`;
  const formatY = (y: number) => `${y} usd`;

  it("shows every line point's tip as its hover", async () => {
    const chart = async (): Promise<ReactElement> => createElement((await import('../ui/components/LineChart')).LineChart, { title: 'Line', series, formatX, formatY });

    expect(await regularUnshown(chart, ['POINT-TIP-A', 'POINT-TIP-B'])).toEqual([]);
  });

  it("shows every mark's tip as its hover", async () => {
    const marks = [
      { x: 3, tip: 'MARK-TIP-3' },
      { x: 7, tip: 'MARK-TIP-7' },
    ];
    const chart = async (): Promise<ReactElement> => createElement((await import('../ui/components/LineChart')).LineChart, { title: 'Line', series, formatX, formatY, marks });

    expect(await regularUnshown(chart, ['MARK-TIP-3', 'MARK-TIP-7'])).toEqual([]);
  });

  it('draws something more when the zero line is asked for', () => {
    const without = renderToStaticMarkup(createElement(LineChart, { title: 'Line', series, formatX, formatY, zeroLine: false }));
    const withZero = renderToStaticMarkup(createElement(LineChart, { title: 'Line', series, formatX, formatY, zeroLine: true }));

    expect(withZero).not.toBe(without);
  });

  // Two dots of one length and one past 8 hours: each still opens its own tip.
  it("shows every dot's tip as its hover, busy or not", async () => {
    const dots: AxisDot[] = [
      { key: 'd1', minutes: 3, kind: 'warm', name: 'warm return', tip: 'WARM-TIP-1' },
      { key: 'd2', minutes: 3, kind: 'busy', name: 'busy break', tip: 'BUSY-TIP-1' },
      { key: 'd3', minutes: 10, kind: 'cold', name: 'cold return', tip: 'COLD-TIP-1' },
      { key: 'd4', minutes: 600, kind: 'busy', name: 'busy break', tip: 'BUSY-TIP-2' },
    ];
    const chart = async (): Promise<ReactElement> => createElement((await import('../ui/components/BreakDots')).BreakDots, { title: 'Breaks', dots, busyCold: 1 });

    expect(await regularUnshown(chart, ['WARM-TIP-1', 'BUSY-TIP-1', 'COLD-TIP-1', 'BUSY-TIP-2'])).toEqual([]);
  });
});

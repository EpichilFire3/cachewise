import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildCharts, type Charts, type MedianPrefix } from '../core/replayCharts';
import { LineChart } from '../ui/components/LineChart';
import { CumulativeChart, HistogramChart } from '../ui/screens/ReplayCharts';
import { NoCachingSentence } from '../ui/screens/ReplaySentences';
import { inMode, someWorkingHolds, unshown, workingsIn } from './chartTipsRig';
import { restoreStorage } from './displayModeRig';
import { T0 } from './jsonl';
import { chartsOf, MIN, nonBusyGaps, PREFIX, PRICES, replay, REPLAY_MODEL } from './replayFixtures';
import { said } from './statementText';

// Spec Behaviour 21 and 18: the Replay screen draws a cumulative line per policy ("No chart draws no
// caching", ticket #71 Behaviour 8: a sentence states it), the away-gap histogram with non-busy and busy
// series, the break-even curve from 0 to 8 hours with the non-busy away gaps marked, and the value of the
// next ping with its zero line. Spec 12: every displayed number has its inputs shown, among them the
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

/** The break-even chart over the charts, built after the mode is in storage. */
function breakEven(charts: Charts, median: MedianPrefix): () => Promise<ReactElement> {
  return async () => createElement((await import('../ui/screens/ReplayCharts')).BreakEvenChart, { charts, median });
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

  it('draws a non-busy series on the histogram', () => {
    const closed = [
      { end: T0 + 10 * MIN, durationMs: 10 * MIN, busy: false },
      { end: T0 + 60 * MIN, durationMs: 20 * MIN, busy: true },
    ];
    const charts = buildCharts(closed, [{ prefix: PREFIX, model: REPLAY_MODEL }], PRICES);

    const markup = renderToStaticMarkup(createElement(HistogramChart, { charts }));

    expect(markup.toLowerCase()).toContain('non-busy');
  });

  it('draws a busy series on the histogram besides the non-busy one', () => {
    const closed = [
      { end: T0 + 10 * MIN, durationMs: 10 * MIN, busy: false },
      { end: T0 + 60 * MIN, durationMs: 20 * MIN, busy: true },
    ];
    const charts = buildCharts(closed, [{ prefix: PREFIX, model: REPLAY_MODEL }], PRICES);

    const markup = renderToStaticMarkup(createElement(HistogramChart, { charts }));

    expect(markup.toLowerCase().replaceAll('non-busy', '')).toContain('busy');
  });

  it('marks the non-busy away gaps on the break-even chart, one hover per mark', async () => {
    const { charts, median } = chartsOf(nonBusyGaps());

    const unmarked = await accessibleRows(breakEven({ ...charts, awayMarks: [] }, median));
    const marked = await accessibleRows(breakEven({ ...charts, awayMarks: [10, 60, 200] }, median));

    expect(marked - unmarked).toBeGreaterThanOrEqual(3);
  });

  it('draws the break-even curve out to 8 hours, not only its first hour', async () => {
    const { charts, median } = chartsOf(nonBusyGaps());
    const beyondFirstHour = charts.breakEven.filter((p) => p.minutes > 60).length;

    const full = await accessibleRows(breakEven({ ...charts, awayMarks: [] }, median));
    const firstHour = await accessibleRows(breakEven({ ...charts, awayMarks: [], breakEven: charts.breakEven.filter((p) => p.minutes <= 60) }, median));

    expect(charts.breakEven[0]?.minutes).toBe(0);
    expect(charts.breakEven.at(-1)?.minutes).toBe(480);
    expect(beyondFirstHour).toBeGreaterThan(0);
    expect(full - firstHour).toBeGreaterThanOrEqual(beyondFirstHour);
  });

  it("shows the price file's checked date in a hover on the cumulative chart", async () => {
    const cumulative = async (): Promise<ReactElement> => createElement((await import('../ui/screens/ReplayCharts')).CumulativeChart, { replay: replay() });

    expect(await regularHoverHolds(cumulative, '2026-11-30')).toBe(true);
  });

  it("shows the price file's checked date in a hover on the break-even chart", async () => {
    const { charts, median } = chartsOf(nonBusyGaps());

    expect(await regularHoverHolds(breakEven(charts, median), '2026-11-30')).toBe(true);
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

  it("shows both the busy and the non-busy bar's tip as its hover", async () => {
    const bars = [
      { label: '0-5', nonBusy: { value: 2, tip: 'NB-TIP-1' }, busy: { value: 3, tip: 'BZ-TIP-1' } },
      { label: '5-10', nonBusy: { value: 4, tip: 'NB-TIP-2' }, busy: { value: 1, tip: 'BZ-TIP-2' } },
    ];
    const chart = async (): Promise<ReactElement> => createElement((await import('../ui/components/Histogram')).Histogram, { title: 'Gaps', bars });

    expect(await regularUnshown(chart, ['NB-TIP-1', 'BZ-TIP-1', 'NB-TIP-2', 'BZ-TIP-2'])).toEqual([]);
  });
});

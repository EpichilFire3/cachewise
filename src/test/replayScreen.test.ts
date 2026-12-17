import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { buildCharts } from '../core/replayCharts';
import { Histogram } from '../ui/components/Histogram';
import { LineChart } from '../ui/components/LineChart';
import { BreakEvenChart, CumulativeChart, HistogramChart, NextPingChart } from '../ui/screens/ReplayCharts';
import { T0 } from './jsonl';
import { chartsOf, MIN, nonBusyGaps, PREFIX, PRICES, replay, REPLAY_MODEL } from './replayFixtures';
import { textIn } from './screens';

// Spec Behaviour 21 and 18: the Replay screen draws the cumulative cost per policy with the
// "no caching" reference line, the away-gap histogram with non-busy and busy series, the
// break-even curve from 0 to 8 hours with the non-busy away gaps marked, and the value of the
// next ping with its zero line. Spec 12: every displayed number has its inputs shown, among them the
// price file's checked date. Behaviour 16: "The browser's native `title` tooltip is not used for any of
// this"; an SVG <title> text is such a tooltip. A chart's values are the rows of the table under it
// (ChartValues, one row per bar, point or marker), and their text is the page's text.

/** The text of the markup outside any SVG <title> element, which is a native tooltip and no part of what a chart shows. */
function shown(markup: string): string {
  return textIn(markup.replace(/<title[^>]*>[\s\S]*?<\/title>/g, ''));
}

/** The rows of every table in the markup: a chart's values, one per bar, point or marker. */
function rows(markup: string): number {
  return (markup.match(/<tr\b/g) ?? []).length;
}

describe('Replay charts markup', () => {
  it('draws a cumulative line for every policy', () => {
    const result = replay();

    const markup = renderToStaticMarkup(createElement(CumulativeChart, { replay: result }));

    expect(result.policies.filter((p) => !markup.includes(p.label)).map((p) => p.id)).toEqual([]);
  });

  it('draws the no caching reference line on the cumulative chart', () => {
    const markup = renderToStaticMarkup(createElement(CumulativeChart, { replay: replay() }));

    expect(markup.toLowerCase()).toContain('no caching');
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

  it('marks the non-busy away gaps on the break-even chart, one hover per mark', () => {
    const { charts, median } = chartsOf(nonBusyGaps());

    const unmarked = rows(renderToStaticMarkup(createElement(BreakEvenChart, { charts: { ...charts, awayMarks: [] }, median })));
    const marked = rows(renderToStaticMarkup(createElement(BreakEvenChart, { charts: { ...charts, awayMarks: [10, 60, 200] }, median })));

    expect(marked - unmarked).toBeGreaterThanOrEqual(3);
  });

  it('draws the break-even curve out to 8 hours, not only its first hour', () => {
    const { charts, median } = chartsOf(nonBusyGaps());
    const beyondFirstHour = charts.breakEven.filter((p) => p.minutes > 60).length;

    const full = rows(renderToStaticMarkup(createElement(BreakEvenChart, { charts: { ...charts, awayMarks: [] }, median })));
    const firstHour = rows(
      renderToStaticMarkup(
        createElement(BreakEvenChart, {
          charts: { ...charts, awayMarks: [], breakEven: charts.breakEven.filter((p) => p.minutes <= 60) },
          median,
        }),
      ),
    );

    expect(charts.breakEven[0]?.minutes).toBe(0);
    expect(charts.breakEven.at(-1)?.minutes).toBe(480);
    expect(beyondFirstHour).toBeGreaterThan(0);
    expect(full - firstHour).toBeGreaterThanOrEqual(beyondFirstHour);
  });

  it("shows the price file's checked date in a hover on the cumulative chart", () => {
    const markup = renderToStaticMarkup(createElement(CumulativeChart, { replay: replay() }));

    expect(shown(markup)).toContain('2026-11-30');
  });

  it("shows the price file's checked date in a hover on the break-even chart", () => {
    const { charts, median } = chartsOf(nonBusyGaps());

    const markup = renderToStaticMarkup(createElement(BreakEvenChart, { charts, median }));

    expect(shown(markup)).toContain('2026-11-30');
  });

  it("shows the price file's checked date in a hover on the next-ping chart", () => {
    const { charts, median } = chartsOf(nonBusyGaps());

    const markup = renderToStaticMarkup(createElement(NextPingChart, { charts, median }));

    expect(charts.nextPing.length).toBeGreaterThan(0);
    expect(shown(markup)).toContain('2026-11-30');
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

  it("shows every line point's tip as its hover", () => {
    const markup = renderToStaticMarkup(createElement(LineChart, { title: 'Line', series, formatX, formatY }));

    const text = shown(markup);
    expect(['POINT-TIP-A', 'POINT-TIP-B'].filter((tip) => !text.includes(tip))).toEqual([]);
  });

  it("shows every mark's tip as its hover", () => {
    const marks = [
      { x: 3, tip: 'MARK-TIP-3' },
      { x: 7, tip: 'MARK-TIP-7' },
    ];

    const markup = renderToStaticMarkup(createElement(LineChart, { title: 'Line', series, formatX, formatY, marks }));

    const text = shown(markup);
    expect(['MARK-TIP-3', 'MARK-TIP-7'].filter((tip) => !text.includes(tip))).toEqual([]);
  });

  it('draws something more when the zero line is asked for', () => {
    const without = renderToStaticMarkup(createElement(LineChart, { title: 'Line', series, formatX, formatY, zeroLine: false }));
    const withZero = renderToStaticMarkup(createElement(LineChart, { title: 'Line', series, formatX, formatY, zeroLine: true }));

    expect(withZero).not.toBe(without);
  });

  it("shows both the busy and the non-busy bar's tip as its hover", () => {
    const bars = [
      { label: '0-5', nonBusy: { value: 2, tip: 'NB-TIP-1' }, busy: { value: 3, tip: 'BZ-TIP-1' } },
      { label: '5-10', nonBusy: { value: 4, tip: 'NB-TIP-2' }, busy: { value: 1, tip: 'BZ-TIP-2' } },
    ];

    const markup = renderToStaticMarkup(createElement(Histogram, { title: 'Gaps', bars }));

    const text = shown(markup);
    expect(['NB-TIP-1', 'BZ-TIP-1', 'NB-TIP-2', 'BZ-TIP-2'].filter((tip) => !text.includes(tip))).toEqual([]);
  });
});

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { buildCharts, type Charts, type ClosedAway, type MedianPrefix } from '../core/replayCharts';
import { replayHistory } from '../core/replay';
import { Histogram } from '../ui/components/Histogram';
import { LineChart } from '../ui/components/LineChart';
import { BreakEvenChart, CumulativeChart, HistogramChart, NextPingChart } from '../ui/screens/ReplayCharts';
import { T0 } from './jsonl';
import { MIN, PREFIX, PRICES, REPLAY_MODEL, req, session } from './replayFixtures';

// Spec Behaviour 21 and 18: the Replay screen draws the cumulative cost per policy with the
// "no caching" reference line, the away-gap histogram with non-busy and busy series, the
// break-even curve from 0 to 8 hours with the non-busy away gaps marked, and the value of the
// next ping with its zero line. Spec 12: every displayed number has a hover showing its inputs,
// among them the price file's checked date. A hover is an SVG <title> text.

function replay() {
  return replayHistory([session([req('msg_1', T0, { write1h: PREFIX }), req('msg_2', T0 + 10 * MIN, { read: PREFIX })])], PRICES);
}

function titles(markup: string): string[] {
  return [...markup.matchAll(/<title[^>]*>([\s\S]*?)<\/title>/g)].map((m) => m[1] ?? '');
}

/** Forty closed non-busy away gaps of 1 to 40 minutes: past the 30-gap floor, so the next-ping curve is drawn. */
function nonBusyGaps(): ClosedAway[] {
  return Array.from({ length: 40 }, (_, k) => ({ end: T0 + (k + 1) * 60 * MIN, durationMs: (k + 1) * MIN, busy: false }));
}

function chartsOf(closed: ClosedAway[]): { charts: Charts; median: MedianPrefix } {
  const charts = buildCharts(closed, [{ prefix: PREFIX, model: REPLAY_MODEL }], PRICES);
  if (charts.median === null) throw new Error('the charts carry no median prefix');
  return { charts, median: charts.median };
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

    const unmarked = titles(renderToStaticMarkup(createElement(BreakEvenChart, { charts: { ...charts, awayMarks: [] }, median })));
    const marked = titles(
      renderToStaticMarkup(createElement(BreakEvenChart, { charts: { ...charts, awayMarks: [10, 60, 200] }, median })),
    );

    expect(marked.length - unmarked.length).toBeGreaterThanOrEqual(3);
  });

  it('draws the break-even curve out to 8 hours, not only its first hour', () => {
    const { charts, median } = chartsOf(nonBusyGaps());
    const beyondFirstHour = charts.breakEven.filter((p) => p.minutes > 60).length;

    const full = titles(renderToStaticMarkup(createElement(BreakEvenChart, { charts: { ...charts, awayMarks: [] }, median })));
    const firstHour = titles(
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
    expect(full.length - firstHour.length).toBeGreaterThanOrEqual(beyondFirstHour);
  });

  it("shows the price file's checked date in a hover on the cumulative chart", () => {
    const markup = renderToStaticMarkup(createElement(CumulativeChart, { replay: replay() }));

    expect(titles(markup).some((t) => t.includes('2026-11-30'))).toBe(true);
  });

  it("shows the price file's checked date in a hover on the break-even chart", () => {
    const { charts, median } = chartsOf(nonBusyGaps());

    const markup = renderToStaticMarkup(createElement(BreakEvenChart, { charts, median }));

    expect(titles(markup).some((t) => t.includes('2026-11-30'))).toBe(true);
  });

  it("shows the price file's checked date in a hover on the next-ping chart", () => {
    const { charts, median } = chartsOf(nonBusyGaps());

    const markup = renderToStaticMarkup(createElement(NextPingChart, { charts, median }));

    expect(charts.nextPing.length).toBeGreaterThan(0);
    expect(titles(markup).some((t) => t.includes('2026-11-30'))).toBe(true);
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

    const hovers = titles(markup);
    expect(['POINT-TIP-A', 'POINT-TIP-B'].filter((tip) => !hovers.some((t) => t.includes(tip)))).toEqual([]);
  });

  it("shows every mark's tip as its hover", () => {
    const marks = [
      { x: 3, tip: 'MARK-TIP-3' },
      { x: 7, tip: 'MARK-TIP-7' },
    ];

    const markup = renderToStaticMarkup(createElement(LineChart, { title: 'Line', series, formatX, formatY, marks }));

    const hovers = titles(markup);
    expect(['MARK-TIP-3', 'MARK-TIP-7'].filter((tip) => !hovers.some((t) => t.includes(tip)))).toEqual([]);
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

    const hovers = titles(markup);
    expect(['NB-TIP-1', 'BZ-TIP-1', 'NB-TIP-2', 'BZ-TIP-2'].filter((tip) => !hovers.some((t) => t.includes(tip)))).toEqual([]);
  });
});

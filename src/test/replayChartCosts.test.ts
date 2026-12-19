import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { replayHistory } from '../core/replay';
import type { Charts, MedianPrefix } from '../core/replayCharts';
import { BreakEvenChart, CumulativeChart, NextPingChart } from '../ui/screens/ReplayCharts';
import { hoverWorking, inMode, triggersIn, unshown } from './chartTipsRig';
import { restoreStorage } from './displayModeRig';
import { T0 } from './jsonl';
import { textOf } from './liveFixtures';
import { chartsOf, MIN, nonBusyGaps, PREFIX, PRICES, replay, req, session } from './replayFixtures';
import { tableHeaded } from './statementText';

// Spec e2-tokens-first Behaviour 19, with 7 for the value cells: what the three cost charts of Replay say in a
// tip, a value cell, a drawn label and an axis tick. PRICE: $1 per million input, $5 output, write 5m x1.25,
// write 1h x2, read x0.1; every prefix is 100,000 tokens. The cumulative chart is drawn over replay(): a 1-hour
// write, read 10 minutes later. A tip is the working a hover opens in Regular (chartTipsRig.ts).

afterEach(() => {
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** The break-even charts at the two ends of the curve, 0 minutes and 8 hours, with no away gap marked. */
function breakEvenEnds(): { charts: Charts; median: MedianPrefix } {
  const { charts, median } = chartsOf(nonBusyGaps());
  return { charts: { ...charts, awayMarks: [], breakEven: charts.breakEven.filter((p) => p.minutes === 0 || p.minutes === 480) }, median };
}

type Build = () => Promise<ReactElement>;

// Each is built after the mode is in storage, from modules loaded afresh.
const cumulative: Build = async () => createElement((await import('../ui/screens/ReplayCharts')).CumulativeChart, { replay: replay() });
const breakEven: Build = async () => createElement((await import('../ui/screens/ReplayCharts')).BreakEvenChart, breakEvenEnds());
const nextPing: Build = async () => createElement((await import('../ui/screens/ReplayCharts')).NextPingChart, chartsOf(nonBusyGaps()));

/** The working each drawn element of the chart opens on hover; a figure in the text beside the chart is not one. */
function chartTips(build: Build): Promise<string[]> {
  return inMode('regular', build, async (page) => {
    const workings: string[] = [];
    for (const trigger of triggersIn(page.root).filter(({ element }) => element.hasAttribute('data-tip'))) {
      workings.push((await hoverWorking(trigger)) ?? '');
    }
    return workings;
  });
}

/** The rows of the chart's values table in Accessible, lower case. */
const valueRows = (build: Build): Promise<string[][]> => inMode('accessible', build, (page) => tableHeaded(page.markup(), /./).rows);

/** Tokens, then the cell's one dollar figure; the cell of the tip's inputs lists several. */
const VALUE_CELL = /^(?!.*at api prices)[^$]*\d[\d.,]*[km]? tokens[^$]*\$[\d.,]+[^$]*$/;

describe('chart tips', () => {
  const charts: { name: string; chart: Build; leads: RegExp }[] = [
    { name: 'cumulative chart', chart: cumulative, leads: /^[^$]*\d[\d.,]*[kM]? tokens, \$\d/ },
    { name: 'break-even chart', chart: breakEven, leads: /^[^$]*\d[\d.,]*[kM]? tokens, \$\d/ },
    // The median prefix in tokens, then the value, which can be negative.
    { name: 'next-ping chart', chart: nextPing, leads: /^[^$]*(?:100\.0k|100,000) tokens[^$]*\$\d/ },
  ];

  it.each(charts)('puts tokens before the first dollar figure in every tip of the $name', async ({ chart, leads }) => {
    const found = await chartTips(chart);

    expect({ drawn: found.length > 0, wrong: found.filter((tip) => !leads.test(tip)) }).toEqual({ drawn: true, wrong: [] });
  });

  // Actual: 100,000 written for 0.2, then 100,000 read for 0.01. Fixed pings: 2 pings of 100,010 tokens besides,
  // 0.125 + 0.0201 + 0.01 = 0.1551.
  it('gives the running total of tokens on the cumulative chart, pings included', async () => {
    expect(unshown(await chartTips(cumulative), ['100.0k tokens, $0.2000', '200.0k tokens, $0.2100', '400.0k tokens, $0.1551'])).toEqual([]);
  });

  // A warm read at 0 minutes; at 8 hours a cold 5-minute write and a cold 1-hour write.
  it('gives the tokens each break-even curve is priced on', async () => {
    expect(unshown(await chartTips(breakEven), ['100.0k tokens, $0.0100', '100.0k tokens, $0.1250', '100.0k tokens, $0.2000'])).toEqual([]);
  });

  // 106 pings of 100,010 tokens at 0.01005: 10,601,060 tokens for 1.0653, and with the return 10,701,060 for 1.0753.
  it('counts the pings in the tokens of the fixed pings curve', async () => {
    expect(await chartTips(breakEven)).toContainEqual(expect.stringMatching(/^[^$]*(?:10\.7M tokens, \$1\.08|10\.6M tokens, \$1\.07)/));
  });
});

describe('Accessible value cells', () => {
  const charts: { name: string; chart: Build }[] = [
    { name: 'cumulative chart', chart: cumulative },
    { name: 'break-even chart', chart: breakEven },
    { name: 'next-ping chart', chart: nextPing },
  ];

  it.each(charts)('hold tokens before one dollar figure in every row of the $name', async ({ chart }) => {
    const rows = await valueRows(chart);

    expect({ listed: rows.length > 0, wrong: rows.filter((row) => !row.some((cell) => VALUE_CELL.test(cell))) }).toEqual({ listed: true, wrong: [] });
  });

  it('hold the running total of the cumulative chart', async () => {
    const values = (await valueRows(cumulative)).flat().filter((cell) => VALUE_CELL.test(cell));

    expect(values).toContainEqual(expect.stringContaining('200.0k tokens, $0.2100'));
  });
});

describe('drawn labels', () => {
  /** The texts written on the drawing, lower case. */
  function drawn(chart: ReactElement): string[] {
    return [...renderToStaticMarkup(chart).matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/g)].map((m) => textOf(m[1] ?? '').trim());
  }

  // A 1-hour write and thirty reads a minute apart: 31 x 100,000 tokens uncached cost 3.10, far above every policy.
  it('writes tokens and dollars on the No caching line beyond the axis', () => {
    const lines = [req('msg_0', T0, { write1h: PREFIX }), ...Array.from({ length: 30 }, (_, k) => req(`msg_${k + 1}`, T0 + (k + 1) * MIN, { read: PREFIX }))];

    const texts = drawn(createElement(CumulativeChart, { replay: replayHistory([session(lines)], PRICES) }));

    expect(texts).toContainEqual(expect.stringContaining('3.1m tokens, $3.10'));
  });

  // No caching stays within the axis of replay(), so every dollar figure drawn is a tick.
  const charts: { name: string; chart: () => ReactElement }[] = [
    { name: 'cumulative chart', chart: () => createElement(CumulativeChart, { replay: replay() }) },
    { name: 'break-even chart', chart: () => createElement(BreakEvenChart, breakEvenEnds()) },
    { name: 'next-ping chart', chart: () => createElement(NextPingChart, chartsOf(nonBusyGaps())) },
  ];

  it.each(charts)('keeps bare dollars on the axis of the $name', ({ chart }) => {
    const dollars = drawn(chart()).filter((text) => text.includes('$'));

    expect({ drawn: dollars.length > 0, worded: dollars.filter((text) => !/^-?\$[\d.,]+$/.test(text)) }).toEqual({ drawn: true, worded: [] });
  });
});

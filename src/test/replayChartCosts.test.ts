import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CumulativeChart, NextPingChart } from '../ui/screens/ReplayCharts';
import { beyondFigure, inMode, workingsIn } from './chartTipsRig';
import { restoreStorage } from './displayModeRig';
import { textOf } from './liveFixtures';
import { chartsOf, nonBusyGaps, replay } from './replayFixtures';
import { tableHeaded } from './statementText';
import { cheapReads } from './timeAxisRig';

// Ticket #93 Behaviour 3, 6 and 10: what the three cost charts of Replay say in a tip, a value cell, a drawn label
// and an axis tick. PRICE: $1 per million input, $5 output, write 5m x1.25, write 1h x2, read x0.1; every prefix is
// 100,000 tokens. The cumulative chart is drawn over replay(): a 1-hour write, read 10 minutes later; it draws each
// policy's cumulative cost less actual's (ticket #71 Behaviour 22). A tip is what a hover opens in Regular
// (chartTipsRig.ts).

afterEach(() => {
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

type Build = () => Promise<ReactElement>;

// Each is built after the mode is in storage, from modules loaded afresh.
const cumulative: Build = async () => createElement((await import('../ui/screens/ReplayCharts')).CumulativeChart, { replay: replay() });
/** The zones alone, with no break drawn on them: a break's dot is not priced. */
const zones: Build = async () => createElement((await import('../ui/screens/ReplayCharts')).ZonesChart, { ...chartsOf(nonBusyGaps()), breaks: [] });
/** The zones at the rig's cheap reads (timeAxisRig.ts): the fixed pings are then the cheapest just past an hour. */
const pingZones: Build = async () => createElement((await import('../ui/screens/ReplayCharts')).ZonesChart, { ...cheapReads(), breaks: [] });
const nextPing: Build = async () => createElement((await import('../ui/screens/ReplayCharts')).NextPingChart, chartsOf(nonBusyGaps()));

/** The rows of the chart's values table in Accessible, lower case. */
const valueRows = (build: Build): Promise<string[][]> => inMode('accessible', build, (page) => tableHeaded(page.markup(), /./).rows);

/** One dollar figure, with no mention of what it is priced at. */
const VALUE_CELL = /^(?!.*at api prices)[^$]*\$[\d.,]+[^$]*$/;

describe('chart tips', () => {
  const charts: { name: string; chart: Build }[] = [
    { name: 'cumulative chart', chart: cumulative },
    { name: 'zones chart', chart: zones },
    { name: 'next-ping chart', chart: nextPing },
  ];

  it.each(charts)('hold nothing but an exact count and a range on the $name', async ({ chart }) => {
    const found = await inMode('regular', chart, async (page) => ({ drawn: page.markup().includes('<svg'), beyond: beyondFigure(await workingsIn(page.root)) }));

    expect(found).toEqual({ drawn: true, beyond: [] });
  });
});

describe('Accessible value cells', () => {
  const charts: { name: string; chart: Build }[] = [
    { name: 'cumulative chart', chart: cumulative },
    { name: 'next-ping chart', chart: nextPing },
  ];

  it.each(charts)('hold one dollar figure in every row of the $name', async ({ chart }) => {
    const rows = await valueRows(chart);

    expect({ listed: rows.length > 0, wrong: rows.filter((row) => !row.some((cell) => VALUE_CELL.test(cell))) }).toEqual({ listed: true, wrong: [] });
  });

  // Spec e4 Behaviour 12: the zones are the lower envelope of the three costs. A warm read up to 5 minutes and, on
  // the 1-hour window, up to an hour, 0.01; past it the cold 5-minute write, 0.125. The cold 1-hour write, 0.2, is never the lowest.
  it('hold the cost of its zone in every row of the zones chart', async () => {
    const rows = await valueRows(zones);

    expect(rows.map((row) => /\$[\d.]*\d/.exec(row.join(' | '))?.[0])).toEqual(['$0.01', '$0.01', '$0.13']);
  });

  // At a read of 0.005 and a ping of 100,010 tokens for 0.00505, the pings are the cheapest from 13 of them, just past
  // an hour, to 23, at 108 minutes: 0.07065 to 0.12115, the return included.
  it('count the pings in the cost of a zone of pings', async () => {
    const rows = await valueRows(pingZones);

    expect(rows.map((row) => row.join(' | '))).toContainEqual(expect.stringMatching(/\$0\.07(?!\d).*\$0\.12(?!\d)/));
  });

  // Less actual's 0.2 at the write: all 5-minute 0.125, 0.075 less. Less actual's 0.21 at the read: all 5-minute
  // 0.25, 0.04 more, and fixed pings 0.125 + 2 x 0.01005 + 0.01 = 0.1551, 0.0549 less.
  it("hold each policy's difference from actual at that time on the cumulative chart, pings included", async () => {
    const values = (await valueRows(cumulative)).flat();

    const wanted = [/-\$0\.08(?!\d)|\$0\.08 less/, /\+\$0\.04(?!\d)|\$0\.04 more/, /-\$0\.05(?!\d)|\$0\.05 less/];
    expect(wanted.filter((difference) => !values.some((cell) => difference.test(cell))).map(String)).toEqual([]);
  });
});

describe('drawn labels', () => {
  /** The texts written on the drawing, lower case. */
  function drawn(chart: ReactElement): string[] {
    return [...renderToStaticMarkup(chart).matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/g)].map((m) => textOf(m[1] ?? '').trim());
  }

  // Every dollar figure drawn is a tick, a figure with its signs and no word. The zones have no cost axis (spec e4 Behaviour 17: "the shared time axis").
  const charts: { name: string; chart: () => ReactElement }[] = [
    { name: 'cumulative chart', chart: () => createElement(CumulativeChart, { replay: replay() }) },
    { name: 'next-ping chart', chart: () => createElement(NextPingChart, chartsOf(nonBusyGaps())) },
  ];

  it.each(charts)('keeps bare dollars on the axis of the $name', ({ chart }) => {
    const dollars = drawn(chart()).filter((text) => text.includes('$'));

    expect({ drawn: dollars.length > 0, worded: dollars.filter((text) => !/^[-+~<]*\$[\d.,]+$/.test(text)) }).toEqual({ drawn: true, worded: [] });
  });
});

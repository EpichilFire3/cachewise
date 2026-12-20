import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PriceFile } from '../core/pricing';
import { buildCharts } from '../core/replayCharts';
import { CumulativeChart, NextPingChart } from '../ui/screens/ReplayCharts';
import { hoverWorking, inMode, triggersIn } from './chartTipsRig';
import { restoreStorage } from './displayModeRig';
import { textOf } from './liveFixtures';
import { chartsOf, nonBusyGaps, PREFIX, PRICE, replay, REPLAY_MODEL } from './replayFixtures';
import { tableHeaded } from './statementText';

// Spec e2-tokens-first Behaviour 19, with 7 for the value cells: what the three cost charts of Replay say in a
// tip, a value cell, a drawn label and an axis tick. PRICE: $1 per million input, $5 output, write 5m x1.25,
// write 1h x2, read x0.1; every prefix is 100,000 tokens. The cumulative chart is drawn over replay(): a 1-hour
// write, read 10 minutes later; it draws each policy's cumulative cost less actual's (ticket #71 Behaviour 22). A tip is the working a hover opens in Regular (chartTipsRig.ts).

afterEach(() => {
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** A read at half PRICE's: the fixed pings are then the cheapest just past an hour, and the zones have a ping zone. */
const CHEAP_READS: PriceFile = { [REPLAY_MODEL]: { ...PRICE, readMult: 0.05 } };

type Build = () => Promise<ReactElement>;

// Each is built after the mode is in storage, from modules loaded afresh.
const cumulative: Build = async () => createElement((await import('../ui/screens/ReplayCharts')).CumulativeChart, { replay: replay() });
/** The zones alone, with no break drawn on them: a break's dot is not priced. */
const zones: Build = async () => createElement((await import('../ui/screens/ReplayCharts')).ZonesChart, { ...chartsOf(nonBusyGaps()), breaks: [] });
const pingZones: Build = async () => {
  const charts = buildCharts([], [{ prefix: PREFIX, model: REPLAY_MODEL }], CHEAP_READS);
  if (charts.median === null) throw new Error('the charts carry no median prefix');
  return createElement((await import('../ui/screens/ReplayCharts')).ZonesChart, { charts, breaks: [], median: charts.median });
};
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

/**
 * All 5-minute less actual at the read: it writes the 100,000 tokens twice and actual once, 0.25 against 0.21.
 * The tokens lead and the first dollar figure is the difference.
 */
const ALL_5M_AT_10_MINUTES = /^[^$]*(?<![\d.,])(?:100\.0k|100,000) tokens[^$]*\$0\.0400(?!\d)/;

describe('chart tips', () => {
  const charts: { name: string; chart: Build; leads: RegExp }[] = [
    // The tokens written gained or saved, then the dollars, worded as a sentence.
    { name: 'cumulative chart', chart: cumulative, leads: /^[^$]*\d[\d.,]*[kM]? tokens[^$]*\$\d/ },
    // Either form of a cost statement: the short one, or the sentence's "(about $...".
    { name: 'zones chart', chart: zones, leads: /^[^$]*\d[\d.,]*[kM]? tokens(?:, | \(about )\$\d/ },
    // The median prefix in tokens, then the value, which can be negative.
    { name: 'next-ping chart', chart: nextPing, leads: /^[^$]*(?:100\.0k|100,000) tokens[^$]*\$\d/ },
  ];

  it.each(charts)('puts tokens before the first dollar figure in every tip of the $name', async ({ chart, leads }) => {
    const found = await chartTips(chart);

    expect({ drawn: found.length > 0, wrong: found.filter((tip) => !leads.test(tip)) }).toEqual({ drawn: true, wrong: [] });
  });

  // Less actual's 0.2 at the write: all 5-minute 0.125, 0.075 apart. Less actual's 0.21 at the read: all 5-minute
  // 0.25 with 100,000 more written, and fixed pings 0.125 + 2 x 0.01005 + 0.01 = 0.1551, 0.0549 apart with as many written.
  it("gives each policy's difference from actual at that time on the cumulative chart, pings included", async () => {
    const found = await chartTips(cumulative);

    const wanted = [/^[^$]*tokens[^$]*\$0\.0750(?!\d)/, ALL_5M_AT_10_MINUTES, /^[^$]*tokens[^$]*\$0\.0549(?!\d)/];
    expect(wanted.filter((difference) => !found.some((tip) => difference.test(tip))).map(String)).toEqual([]);
  });

  // Spec e4 Behaviour 12: the zones are the lower envelope of the three costs. A warm read up to 5 minutes and, on
  // the 1-hour window, up to an hour; past it the cold 5-minute write. The cold 1-hour write, 0.2, is never the lowest.
  it('gives the tokens and the cost of every zone', async () => {
    const found = await chartTips(zones);

    expect(found.map((tip) => /^[^$]*(?<![\d.,])(?:100\.0k|100,000) tokens(?:, | \(about )(\$[\d.]*\d)/.exec(tip)?.[1])).toEqual(['$0.0100', '$0.0100', '$0.1250']);
  });

  // At a read of 0.005 and a ping of 100,010 tokens for 0.00505, the pings are the cheapest from 13 of them, just past
  // an hour, to 23, at 108 minutes: 1,400,130 tokens for 0.07065 to 2,400,230 tokens for 0.12115, the return included.
  it('counts the pings in the tokens of a zone of pings', async () => {
    const found = await chartTips(pingZones);

    const figures = [/(?<![\d.,])(?:1\.4M|1,400,130)(?![\d,])/, /(?<![\d.,])(?:2\.4M|2,400,230)(?![\d,])/, /\$0\.070[67](?!\d)/, /\$0\.121[12](?!\d)/];
    expect(found.map((tip) => figures.filter((figure) => !figure.test(tip)).length)).toContain(0);
  });
});

describe('Accessible value cells', () => {
  const charts: { name: string; chart: Build }[] = [
    { name: 'cumulative chart', chart: cumulative },
    { name: 'next-ping chart', chart: nextPing },
  ];

  it.each(charts)('hold tokens before one dollar figure in every row of the $name', async ({ chart }) => {
    const rows = await valueRows(chart);

    expect({ listed: rows.length > 0, wrong: rows.filter((row) => !row.some((cell) => VALUE_CELL.test(cell))) }).toEqual({ listed: true, wrong: [] });
  });

  // Every zone's own cost, its tokens first: the costs of the zones' tips above, in the zones' order.
  it('hold tokens before the cost of its zone in every row of the zones chart', async () => {
    const rows = await valueRows(zones);

    const costs = rows.map((row) => row.map((cell) => /^[^$]*(?<![\d.,])(?:100\.0k|100,000) tokens(?:, | \(about )(\$[\d.]*\d)/.exec(cell)?.[1]).find((cost) => cost !== undefined));
    expect(costs).toEqual(['$0.0100', '$0.0100', '$0.1250']);
  });

  it("hold a policy's difference from actual on the cumulative chart", async () => {
    const values = (await valueRows(cumulative)).flat().filter((cell) => VALUE_CELL.test(cell));

    expect(values).toContainEqual(expect.stringMatching(ALL_5M_AT_10_MINUTES));
  });
});

describe('drawn labels', () => {
  /** The texts written on the drawing, lower case. */
  function drawn(chart: ReactElement): string[] {
    return [...renderToStaticMarkup(chart).matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/g)].map((m) => textOf(m[1] ?? '').trim());
  }

  // Every dollar figure drawn is a tick. The zones have no cost axis (spec e4 Behaviour 17: "the shared time axis").
  const charts: { name: string; chart: () => ReactElement }[] = [
    { name: 'cumulative chart', chart: () => createElement(CumulativeChart, { replay: replay() }) },
    { name: 'next-ping chart', chart: () => createElement(NextPingChart, chartsOf(nonBusyGaps())) },
  ];

  it.each(charts)('keeps bare dollars on the axis of the $name', ({ chart }) => {
    const dollars = drawn(chart()).filter((text) => text.includes('$'));

    expect({ drawn: dollars.length > 0, worded: dollars.filter((text) => !/^-?\$[\d.,]+$/.test(text)) }).toEqual({ drawn: true, worded: [] });
  });
});

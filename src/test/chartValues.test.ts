import type { QueryKey } from '@tanstack/react-query';
import { createElement, type ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Break } from '../core/breaks';
import type { TimelineRequest } from '../core/howItWorks';
import type { Money } from '../core/pricing';
import { replayHistory } from '../core/replay';
import type { ReplayResponse } from '../server/app';
import type { AxisDot } from '../ui/components/TimeAxis';
import { around, countOf, inMode, tableText, triggersIn, unread, unshown, workingsIn } from './chartTipsRig';
import { type ModePage, restoreStorage } from './displayModeRig';
import { removeTempDirs, T0 } from './jsonl';
import { chartsOf, MIN, nonBusyGaps, PREFIX, PRICES, replay, req, session } from './replayFixtures';
import { screenData } from './shellScreens';
import { hides } from './theme';

// Ticket #32 (origin discovered; the ticket body and the owner's ruling are the authority), Behaviour 16
// and Behaviour 18. Ruling A: each chart gets a table of every value its hover showed, per bar, point or
// marker with its inputs, under the chart. Behaviour 16: "In Regular, a figure's working ... open[s] in a
// popover ... A popover opens on pointer hover and on keyboard focus of its trigger ... The browser's
// native `title` tooltip is not used for any of this." Behaviour 18: "In Accessible, ... a popover's
// working is printed under its figure". The ruling for charts: in Regular every chart point's working
// opens in a popover on the point and there is no Chart values disclosure; in Accessible the Chart values
// table stays printed under each chart. So in Accessible a chart's values are read in a table with no
// press, in Regular they are read from the chart's popover after a hover, and in neither mode does a chart
// carry an SVG hover (an SVG <title> text is a native tooltip). The tree is mounted on the fake page of
// displayModeRig.ts in the stored mode; read in a table means held in the read text of the page's tables.

afterEach(async () => {
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#x27;': "'", '&#39;': "'" };

/** The text of every SVG <title> in the markup, the svg's own leading title (its name) left out: the native tooltip a chart would show a mouse. */
function svgHovers(markup: string): string[] {
  const named = markup.replace(/(<svg\b[^>]*>)\s*<title\b[^>]*>[\s\S]*?<\/title>/g, '$1');
  return [...named.matchAll(/<title\b[^>]*>([\s\S]*?)<\/title>/g)]
    .map((m) => (m[1] ?? '').replace(/&(amp|lt|gt|quot|#x27|#39);/g, (entity) => ENTITIES[entity] ?? entity))
    .filter((text) => text.trim() !== '');
}

type Build = () => Promise<ReactElement>;

/** The tree in Accessible: what its tables read out. */
const accessibleTables = (build: Build, texts: string[]): Promise<string[]> => inMode('accessible', build, (page) => unread(page.root, texts));

/** The tree in Regular: the texts no hover of its triggers opens in a popover. */
const regularUnshown = (build: Build, texts: string[]): Promise<string[]> =>
  inMode('regular', build, async (page) => unshown(await workingsIn(page.root), texts));

// The chart primitives, with inputs no other text on the page holds.

const formatX = (x: number): string => `${x} qxmin`;
const formatY = (y: number): string => `${y} qyusd`;

const POINT_TIPS = ['point inputs qa1', 'point inputs qa2', 'point inputs qa3'];
const MARK_TIPS = ['mark inputs qb1', 'mark inputs qb2'];
const MARKER_TIP = 'marker inputs qc1';

/** Two series, the second of one point; two marks; one marker. */
async function line(): Promise<ReactElement> {
  const { LineChart } = await import('../ui/components/LineChart');
  return createElement(LineChart, {
    title: 'Line qx',
    series: [
      {
        id: 's1',
        label: 'Series one',
        points: [
          { x: 0, y: -1, tip: 'point inputs qa1' },
          { x: 10, y: 2, tip: 'point inputs qa2' },
        ],
      },
      { id: 's2', label: 'Series two', points: [{ x: 20, y: 7, tip: 'point inputs qa3' }] },
    ],
    formatX,
    formatY,
    marks: [
      { x: 3, tip: 'mark inputs qb1' },
      { x: 7, tip: 'mark inputs qb2' },
    ],
    marker: { x: 10, y: 2, label: 'Marker qx', tip: MARKER_TIP },
  });
}

const DOT_TIPS = ['warm inputs qd1', 'cold inputs qd2', 'busy inputs qd3', 'busy inputs qd4'];

const DOTS: AxisDot[] = [
  { key: 'd1', minutes: 3, kind: 'warm', name: 'Warm return', tip: 'warm inputs qd1' },
  { key: 'd2', minutes: 10, kind: 'cold', name: 'Cold return', tip: 'cold inputs qd2' },
  { key: 'd3', minutes: 10, kind: 'busy', name: 'Busy break', tip: 'busy inputs qd3' },
  { key: 'd4', minutes: 600, kind: 'busy', name: 'Busy break', tip: 'busy inputs qd4' },
];

async function breakDots(): Promise<ReactElement> {
  const { BreakDots } = await import('../ui/components/BreakDots');
  return createElement(BreakDots, { title: 'Breaks qx', dots: DOTS, busyCold: 1 });
}

const ZONE_TIPS = ['zone inputs qh1', 'zone inputs qh2'];

async function zoneStrip(): Promise<ReactElement> {
  const { ZoneStrip } = await import('../ui/components/ZoneStrip');
  return createElement(ZoneStrip, {
    title: 'Zones qx',
    zones: [
      { key: 'z1', action: 'nothing', number: 1, name: 'Nothing', fromMin: 0, toMin: 5, tip: 'zone inputs qh1', text: 'zone text qh1' },
      { key: 'z2', action: 'cold', number: 2, name: 'Cold', fromMin: 5, toMin: 480, tip: 'zone inputs qh2', text: 'zone text qh2' },
    ],
    dots: DOTS,
    busyCold: 1,
  });
}

const money = (n: number): Money => ({ point: n, low: n, high: n });
const COST_INPUTS = 'cost inputs qe1';

async function costGraph(): Promise<ReactElement> {
  const { CostGraph } = await import('../ui/components/CostGraph');
  return createElement(CostGraph, { windowMinutes: 60, read: money(0.05), write: money(1), tokens: 100_000, awayMinutes: 20, inputs: COST_INPUTS });
}

/** Requests on the 1-hour window, 30 minutes apart. */
function timelineRequests(count: number): TimelineRequest[] {
  return Array.from({ length: count }, (_, k) => ({ ts: T0 + k * 30 * MIN, window: '1h' }));
}

async function timeline(count: number): Promise<ReactElement> {
  const { RequestTimeline } = await import('../ui/components/RequestTimeline');
  return createElement(RequestTimeline, { requests: timelineRequests(count), awayMinutes: 10 });
}

// The Replay charts, over the fixtures replayScreen.test.ts uses (replay, nonBusyGaps and chartsOf in replayFixtures.ts).

async function cumulativeChart(): Promise<ReactElement> {
  const { CumulativeChart } = await import('../ui/screens/ReplayCharts');
  return createElement(CumulativeChart, { replay: replay() });
}

const BREAKS: Break[] = [
  { end: T0 + 10 * MIN, durationMs: 10 * MIN, busy: false, isColdReturn: true, tokens: PREFIX, session: 'sess-1' },
  { end: T0 + 60 * MIN, durationMs: 20 * MIN, busy: true, isColdReturn: false, tokens: 0, session: 'sess-1' },
  { end: T0 + 300 * MIN, durationMs: 200 * MIN, busy: false, isColdReturn: false, tokens: 0, session: 'sess-1' },
];

async function outlastChart(): Promise<ReactElement> {
  const { OutlastChart } = await import('../ui/screens/ReplayCharts');
  return createElement(OutlastChart, { breaks: BREAKS });
}

async function zonesChart(): Promise<ReactElement> {
  const { ZonesChart } = await import('../ui/screens/ReplayCharts');
  const { charts, median } = chartsOf(nonBusyGaps());
  return createElement(ZonesChart, { charts, breaks: BREAKS, median });
}

async function nextPingChart(): Promise<ReactElement> {
  const { NextPingChart } = await import('../ui/screens/ReplayCharts');
  const { charts, median } = chartsOf(nonBusyGaps());
  return createElement(NextPingChart, { charts, median });
}

/** In Regular: no SVG hover, and every trigger under the root opens a working that is not empty. */
async function regularHovers(page: ModePage): Promise<{ hovers: string[]; triggered: boolean; unopened: number }> {
  const triggered = triggersIn(page.root).length > 0;
  const workings = await workingsIn(page.root);
  return { hovers: svgHovers(page.markup()), triggered, unopened: workings.filter((working) => working === null || working.trim() === '').length };
}

/** In Accessible: no SVG hover, and the tables read something out. */
function accessibleTabled(page: ModePage): { hovers: string[]; tabled: boolean } {
  return { hovers: svgHovers(page.markup()), tabled: tableText(page.root).length > 0 };
}

describe('line chart', () => {
  const rows: { what: string; tips: string[] }[] = [
    { what: "every point's inputs, in each series", tips: POINT_TIPS },
    { what: "every mark's inputs", tips: MARK_TIPS },
    { what: "the marker's inputs", tips: [MARKER_TIP] },
  ];

  it.each(rows)('reads $what in a table with no button pressed', async ({ tips }) => {
    expect(await accessibleTables(line, tips)).toEqual([]);
  });

  // Demo: "hear each point's value and its inputs" (Ruling in the ledger: the value is formatY(y)).
  it("reads each point's value as the chart formats it in a table", async () => {
    expect(await accessibleTables(line, ['-1 qyusd', '2 qyusd', '7 qyusd'])).toEqual([]);
  });

  it('reads a point tip holding markup characters as text', async () => {
    const tip = `a < b & "c" 'd' <i>qf1</i>`;
    const chart = async (): Promise<ReactElement> => {
      const { LineChart } = await import('../ui/components/LineChart');
      return createElement(LineChart, { title: 'Line qx', series: [{ id: 's1', label: 'Series one', points: [{ x: 0, y: 1, tip }] }], formatX, formatY });
    };

    const tabled = await accessibleTables(chart, [tip]);
    const shown = await regularUnshown(chart, [tip]);

    expect({ tabled, shown }).toEqual({ tabled: [], shown: [] });
  });
});

// Spec e4 Behaviour 17: "The chart draws one dot per break, busy ones included".
describe('break dots', () => {
  it('reads the inputs of every dot, busy ones included, in a table', async () => {
    expect(await accessibleTables(breakDots, DOT_TIPS)).toEqual([]);
  });
});

describe('zone strip', () => {
  it('reads the inputs of every zone and of every dot under them in a table', async () => {
    expect(await accessibleTables(zoneStrip, [...ZONE_TIPS, ...DOT_TIPS])).toEqual([]);
  });
});

describe('cost graph', () => {
  it('reads its inputs in a table', async () => {
    expect(await accessibleTables(costGraph, [COST_INPUTS])).toEqual([]);
  });

  // TF-03 Behaviours 1, 2, 4, 23 and 24: each cost is the short cost statement, its tokens before its dollars.
  it('reads the read and the write cost in a table', async () => {
    expect(await accessibleTables(costGraph, ['100.0k tokens, $0.05', '100.0k tokens, $1.00'])).toEqual([]);
  });
});

describe('every chart', () => {
  const charts: { name: string; chart: Build }[] = [
    { name: 'line chart', chart: line },
    { name: 'break dots', chart: breakDots },
    { name: 'zone strip', chart: zoneStrip },
    { name: 'cost graph', chart: costGraph },
    { name: 'request timeline of 1 request', chart: () => timeline(1) },
    { name: 'request timeline of 3 requests', chart: () => timeline(3) },
    { name: 'request timeline of 100 requests', chart: () => timeline(100) },
    { name: 'cumulative cost chart', chart: cumulativeChart },
    { name: 'outlast chart', chart: outlastChart },
    { name: 'zones chart', chart: zonesChart },
    { name: 'next-ping chart', chart: nextPingChart },
  ];

  // In Regular: no values table and no disclosure, and every element's hover opens its working; in
  // Accessible: the values table, read with no press.
  it.each(charts)('gives the $name no SVG hover and a table of values', async ({ chart }) => {
    const regular = await inMode('regular', chart, async (page) => ({
      ...(await regularHovers(page)),
      tables: countOf(page.root, 'TABLE'),
      disclosures: countOf(page.root, 'DETAILS'),
    }));
    const accessible = await inMode('accessible', chart, accessibleTabled);

    expect({ regular, accessible }).toEqual({
      regular: { hovers: [], triggered: true, unopened: 0, tables: 0, disclosures: 0 },
      accessible: { hovers: [], tabled: true },
    });
  });
});

describe('on a screen', () => {
  async function both(build: Build, data: [QueryKey, unknown][]): Promise<{ regular: unknown; accessible: unknown }> {
    const regular = await inMode('regular', build, regularHovers, data);
    const accessible = await inMode('accessible', build, accessibleTabled, data);
    return { regular, accessible };
  }

  const EXPECTED = { regular: { hovers: [], triggered: true, unopened: 0 }, accessible: { hovers: [], tabled: true } };

  it('gives the Replay screen no SVG hover and a table of values', async () => {
    const data = await screenData();
    const replayScreen = async (): Promise<ReactElement> => createElement((await import('../ui/screens/Replay')).Replay);

    expect(await both(replayScreen, data)).toEqual(EXPECTED);
  });

  it('gives the How it works screen no SVG hover and a table of values', async () => {
    const response: ReplayResponse = {
      logDir: '/logs/checked-here',
      found: true,
      replay: replayHistory([session([req('msg_1', T0, { write5m: 84_321 })])], PRICES),
      hook: { gaps: 0, unpricedGaps: 0, rows: [], inputs: { prices: {}, days: 1 } },
    };
    const data: [QueryKey, unknown][] = [[['replay'], response]];
    const howItWorks = async (): Promise<ReactElement> => createElement((await import('../ui/screens/HowItWorks')).HowItWorks);

    expect(await both(howItWorks, data)).toEqual(EXPECTED);
  });
});

describe('ChartValues', () => {
  const COLUMNS = ['Minutes qg', 'Cost qg', 'Inputs qg'];

  async function values(): Promise<ReactElement> {
    const { ChartValues } = await import('../ui/components/ChartValues');
    return createElement(ChartValues, {
      title: 'Values qg',
      columns: COLUMNS,
      rows: [
        { key: 'r1', cells: ['5 qgmin', '$0.11 qg', 'row one inputs qg1'] },
        { key: 'r2', cells: ['10 qgmin', '$0.22 qg', 'row two inputs qg2'] },
      ],
    });
  }

  const CELLS = ['5 qgmin', '$0.11 qg', 'row one inputs qg1', '10 qgmin', '$0.22 qg', 'row two inputs qg2'];

  it('reads every cell of its rows in a table', async () => {
    expect(await accessibleTables(values, CELLS)).toEqual([]);
  });

  it('reads its column names in the table', async () => {
    expect(await accessibleTables(values, COLUMNS)).toEqual([]);
  });

  it('keeps its shown values out of hidden or visually hidden elements', async () => {
    const path = await inMode('accessible', values, (page) => around(page.root, 'row one inputs qg1'));

    expect({ found: path.length > 0, hiding: path.filter(hides) }).toEqual({ found: true, hiding: [] });
  });
});

describe('no native hover', () => {
  async function inRegular(build: Build, tip: string): Promise<{ hovers: string[]; text: boolean }> {
    return inMode('regular', build, async (page) => ({
      hovers: svgHovers(page.markup()),
      text: (await workingsIn(page.root)).some((working) => working?.includes(tip) === true),
    }));
  }

  it("keeps the marker's inputs out of an SVG hover and in the page's text", async () => {
    expect(await inRegular(line, MARKER_TIP)).toEqual({ hovers: [], text: true });
  });

  it("keeps the cost graph's inputs out of an SVG hover and in the page's text", async () => {
    expect(await inRegular(costGraph, COST_INPUTS)).toEqual({ hovers: [], text: true });
  });
});

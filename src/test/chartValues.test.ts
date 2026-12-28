import type { QueryKey } from '@tanstack/react-query';
import { createElement, type ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LengthBin } from '../core/breaks';
import type { TimelineRequest } from '../core/howItWorks';
import type { Money } from '../core/pricing';
import { replayHistory } from '../core/replay';
import type { ReplayResponse } from '../server/app';
import { around, countOf, inMode, tableText, unread, unshown, workingsIn } from './chartTipsRig';
import { type ModePage, restoreStorage } from './displayModeRig';
import { removeTempDirs, T0 } from './jsonl';
import { MIN, PRICES, req, session } from './replayFixtures';
import { screenData } from './shellScreens';
import { hides } from './theme';

// Ticket #32 (origin discovered; the ticket body and the owner's ruling are the authority) with ticket #93
// Behaviour 6 and 10. Ruling A: each chart gets a table under it with a row per bar, point or marker. In Regular
// the element of a rounded figure opens its exact count and range in a popover on hover and on focus, an element
// with neither opens nothing, and there is no Chart values disclosure; in Accessible the Chart values table is
// printed under each chart with every figure in full, and nothing opens. In neither mode does a chart carry an SVG
// hover (an SVG <title> text is a native tooltip). The tree is mounted on the fake page of displayModeRig.ts in the
// stored mode; read in a table means held in the read text of the page's tables.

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

const POINT_VALUES = ['point in full qa1', 'point in full qa2', 'point in full qa3'];
const MARKER_TIP = 'marker inputs qc1';
const MARKER_VALUE = 'marker in full qc1';

/** Two series, the second of one point; one marker. `values`: what each point reads as in full, in order; formatY's text without them. */
async function line(values: string[] = []): Promise<ReactElement> {
  const { LineChart } = await import('../ui/components/LineChart');
  return createElement(LineChart, {
    title: 'Line qx',
    series: [
      {
        id: 's1',
        label: 'Series one',
        points: [
          { x: 0, y: -1, tip: 'point inputs qa1', value: values[0] },
          { x: 10, y: 2, tip: 'point inputs qa2', value: values[1] },
        ],
      },
      { id: 's2', label: 'Series two', points: [{ x: 20, y: 7, tip: 'point inputs qa3', value: values[2] }] },
    ],
    formatX,
    formatY,
    marker: { x: 10, y: 2, label: 'Marker qx', tip: MARKER_TIP, value: MARKER_VALUE },
  });
}

/** Bars of counts no axis label holds; a count under 1,000 is exact, so no bar has a tip. */
const BINS: LengthBin[] = [
  { fromMin: 1, toMin: 5, warm: 431, cold: 0 },
  { fromMin: 5, toMin: 15, warm: 217, cold: 329 },
  { fromMin: 60, toMin: 240, warm: 0, cold: 878 },
];

async function breakBars(): Promise<ReactElement> {
  const { BreakBars } = await import('../ui/components/BreakBars');
  return createElement(BreakBars, { title: 'Breaks qx', bins: BINS });
}

const money = (n: number): Money => ({ point: n, low: n, high: n });
/** The range of an unverified price: 0.8 to 1.25 of the point. */
const ranged = (n: number): Money => ({ point: n, low: n * 0.8, high: n * 1.25 });

async function costGraph(priced: (n: number) => Money = money): Promise<ReactElement> {
  const { CostGraph } = await import('../ui/components/CostGraph');
  return createElement(CostGraph, { windowMinutes: 60, read: priced(0.05), write: priced(1), tokens: 100_000, awayMinutes: 20 });
}

/** Requests on the 1-hour window, 30 minutes apart. */
function timelineRequests(count: number): TimelineRequest[] {
  return Array.from({ length: count }, (_, k) => ({ ts: T0 + k * 30 * MIN, window: '1h' }));
}

async function timeline(count: number): Promise<ReactElement> {
  const { RequestTimeline } = await import('../ui/components/RequestTimeline');
  return createElement(RequestTimeline, { requests: timelineRequests(count), awayMinutes: 10 });
}

/** In Regular: no SVG hover, whether any hover opened a tooltip, and how many opened an empty one. */
async function regularHovers(page: ModePage): Promise<{ hovers: string[]; opens: boolean; empty: number }> {
  const opened = (await workingsIn(page.root)).filter((working): working is string => working !== null);
  return { hovers: svgHovers(page.markup()), opens: opened.length > 0, empty: opened.filter((working) => working.trim() === '').length };
}

/** In Accessible: no SVG hover, and the tables read something out. */
function accessibleTabled(page: ModePage): { hovers: string[]; tabled: boolean } {
  return { hovers: svgHovers(page.markup()), tabled: tableText(page.root).length > 0 };
}

describe('line chart', () => {
  const rows: { what: string; values: string[] }[] = [
    { what: "every point's figure in full, in each series", values: POINT_VALUES },
    { what: "the marker's figure in full", values: [MARKER_VALUE] },
  ];

  it.each(rows)('reads $what in a table with no button pressed', async ({ values }) => {
    expect(await accessibleTables(() => line(POINT_VALUES), values)).toEqual([]);
  });

  // Demo: "hear each point's value and its inputs" (Ruling in the ledger: the value is formatY(y)).
  it("reads each point's value as the chart formats it in a table", async () => {
    expect(await accessibleTables(() => line(), ['-1 qyusd', '2 qyusd', '7 qyusd'])).toEqual([]);
  });

  it('reads a point tip and a value holding markup characters as text', async () => {
    const tip = `a < b & "c" 'd' <i>qf1</i>`;
    const chart = async (): Promise<ReactElement> => {
      const { LineChart } = await import('../ui/components/LineChart');
      return createElement(LineChart, { title: 'Line qx', series: [{ id: 's1', label: 'Series one', points: [{ x: 0, y: 1, tip, value: tip }] }], formatX, formatY });
    };

    const tabled = await accessibleTables(chart, [tip]);
    const shown = await regularUnshown(chart, [tip]);

    expect({ tabled, shown }).toEqual({ tabled: [], shown: [] });
  });
});

// Spec Behaviour 59: "each bar split Warm and Cold".
describe('break bars', () => {
  it('reads the warm and the cold count of every bar in a table', async () => {
    expect(await accessibleTables(breakBars, ['warm', 'cold', '431', '217', '329', '878'])).toEqual([]);
  });
});

describe('cost graph', () => {
  // Ticket #93 Behaviour 10: in full, exact tokens and the range when low and high differ. 0.04 to 0.0625, 0.80 to 1.25.
  it('reads the range of the read and the write cost in a table', async () => {
    expect(await accessibleTables(() => costGraph(ranged), ['100,000 tokens ($0.04 to $0.06)', '100,000 tokens ($0.80 to $1.25)'])).toEqual([]);
  });

  // Failure 4: one dollar figure at a confirmed price.
  it('reads the read and the write cost in a table', async () => {
    expect(await accessibleTables(() => costGraph(), ['100,000 tokens (~$0.05)', '100,000 tokens (~$1.00)'])).toEqual([]);
  });
});

describe('every chart', () => {
  // Whether a hover opens a tooltip: "A tooltip exists only on a rounded figure" (ticket #93 Behaviour 6). A bar of
  // breaks shows an exact count, and a length or a single dollar estimate has none either.
  const charts: { name: string; chart: Build; opens: boolean }[] = [
    { name: 'line chart', chart: () => line(), opens: true },
    { name: 'break bars', chart: breakBars, opens: false },
    { name: 'cost graph', chart: () => costGraph(), opens: false },
    { name: 'request timeline of 1 request', chart: () => timeline(1), opens: false },
    { name: 'request timeline of 3 requests', chart: () => timeline(3), opens: false },
    { name: 'request timeline of 100 requests', chart: () => timeline(100), opens: false },
  ];

  // In Regular: no values table and no disclosure, and no hover opens an empty tooltip; in Accessible: the values
  // table, read with no press.
  it.each(charts)('gives the $name no SVG hover and a table of values', async ({ chart, opens }) => {
    const regular = await inMode('regular', chart, async (page) => ({
      ...(await regularHovers(page)),
      tables: countOf(page.root, 'TABLE'),
      disclosures: countOf(page.root, 'DETAILS'),
    }));
    const accessible = await inMode('accessible', chart, accessibleTabled);

    expect({ regular, accessible }).toEqual({
      regular: { hovers: [], opens, empty: 0, tables: 0, disclosures: 0 },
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

  const EXPECTED = { regular: { hovers: [], opens: true, empty: 0 }, accessible: { hovers: [], tabled: true } };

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
    expect(await inRegular(() => line(), MARKER_TIP)).toEqual({ hovers: [], text: true });
  });

  // Ticket #93 Failure 4: "a dollar estimate shown alone has no tooltip"; Behaviour 6: with a range, the range and no more.
  // The read price of `ranged`, 0.04 to 0.0625, is the one at 20 minutes away.
  it("opens the cost graph's range and no token count, and nothing at a confirmed price", async () => {
    const opened = async (page: ModePage): Promise<string[]> => (await workingsIn(page.root)).filter((working): working is string => working !== null);

    const confirmed = await inMode('regular', () => costGraph(), opened);
    const range = await inMode('regular', () => costGraph(ranged), opened);

    expect({ confirmed, range: unshown(range, ['$0.04 to $0.06']), counted: range.filter((tip) => /token/i.test(tip)) }).toEqual({ confirmed: [], range: [], counted: [] });
  });
});

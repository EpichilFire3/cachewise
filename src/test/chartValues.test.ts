import type { QueryKey } from '@tanstack/react-query';
import { createElement, Fragment, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TimelineRequest } from '../core/howItWorks';
import type { Money } from '../core/pricing';
import { replayHistory } from '../core/replay';
import { buildCharts, type Charts, type ClosedAway, type MedianPrefix } from '../core/replayCharts';
import type { ReplayResponse } from '../server/app';
import { ChartValues } from '../ui/components/ChartValues';
import { CostGraph } from '../ui/components/CostGraph';
import { Details, DetailsButton } from '../ui/components/Details';
import { Histogram } from '../ui/components/Histogram';
import { LineChart } from '../ui/components/LineChart';
import { RequestTimeline } from '../ui/components/RequestTimeline';
import { HowItWorks } from '../ui/screens/HowItWorks';
import { Replay } from '../ui/screens/Replay';
import { BreakEvenChart, CumulativeChart, HistogramChart, NextPingChart } from '../ui/screens/ReplayCharts';
import { mount, norm, type Page } from './detailsRig';
import { removeTempDirs, T0 } from './jsonl';
import { MIN, PREFIX, PRICES, REPLAY_MODEL, req, session } from './replayFixtures';
import { renderSeeded } from './screens';
import { NOW } from './shellFixtures';
import { screenData } from './shellScreens';
import { declared, rulesCovering, type El } from './theme';

// Ticket #32 (origin discovered; the ticket body and the owner's ruling are the authority). Ruling A: each
// chart gets a table of every value its hover shows, per bar, point or marker with its inputs, behind the
// existing Show details control, under the chart; the table is reached by keyboard and read by a screen
// reader, and the SVG hovers stay as they are for the mouse. The tree is mounted on the fake page of
// detailsRig.ts and each Show details control is clicked, as Enter on a focused button does. A chart's
// hovers are the SVG <title> texts of its markup; read in a table means held in the shown text of the
// page's tables.

const pages: Page[] = [];

async function open(tree: ReactElement, data?: Parameters<typeof mount>[2]): Promise<Page> {
  const page = await mount(tree, NOW, data);
  pages.push(page);
  return page;
}

afterEach(async () => {
  // Each page unmounts and settles before the globals it stubbed are removed.
  for (const page of pages.splice(0)) await page.unmount();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

/** The chart in a Details of its own with a Show details control, as a card on a screen holds it. */
function carded(chart: ReactElement): ReactElement {
  return createElement(Details, { children: createElement(Fragment, null, createElement(DetailsButton, { of: 'Card qx' }), chart) });
}

/** Presses every Show details control on the page, last first, so a control that changes its own words leaves the others where they were. */
async function pressAll(page: Page): Promise<void> {
  for (const nth of [...page.places('show details').keys()].toReversed()) await page.press('show details', nth);
}

/**
 * A matchMedia stand-in on the fake page, which has none, for a screen that asks whether motion should be
 * reduced: no reduced motion, as playbackRig.ts answers with `reduced` false. Removed by the
 * afterEach's unstubAllGlobals, once the page has unmounted.
 */
function stubMatchMedia(): void {
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: /prefers-reduced-motion\s*:\s*no-preference/.test(media),
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => true,
  }));
}

/** Lower case with no whitespace: text split over cells or text nodes compares the same. */
const squash = (text: string): string => norm(text).replace(/\s/g, '');

/** What the page's tables give a screen reader, squashed. */
const tableText = (page: Page): string => squash(page.tables().map((table) => table.text).join(' '));

/** The texts the page's tables do not read out. */
function unread(page: Page, texts: string[]): string[] {
  const read = tableText(page);
  return texts.filter((text) => !read.includes(squash(text)));
}

/** The texts the page's tables already read out. */
function readOut(page: Page, texts: string[]): string[] {
  const read = tableText(page);
  return texts.filter((text) => read.includes(squash(text)));
}

const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#x27;': "'", '&#39;': "'" };

/** The text of every SVG <title> in the markup, the svg's own leading title (its name) left out: what the chart's hovers show a mouse. */
function svgHovers(markup: string): string[] {
  const named = markup.replace(/(<svg\b[^>]*>)\s*<title\b[^>]*>[\s\S]*?<\/title>/g, '$1');
  return [...named.matchAll(/<title\b[^>]*>([\s\S]*?)<\/title>/g)]
    .map((m) => (m[1] ?? '').replace(/&(amp|lt|gt|quot|#x27|#39);/g, (entity) => ENTITIES[entity] ?? entity))
    .filter((text) => text.trim() !== '');
}

/** Whether the element is kept from a reader: hidden, aria-hidden, or hidden by a rule of the theme. */
function hides(el: El): boolean {
  const covering = rulesCovering(el);
  return (
    el.attrs.includes('hidden') ||
    el.attrs.includes('aria-hidden') ||
    declared(covering, ['display']).includes('none') ||
    declared(covering, ['visibility']).includes('hidden') ||
    declared(covering, ['clip', 'clip-path']).some((v) => !['auto', 'none'].includes(v))
  );
}

// The chart primitives, with inputs no other text on the page holds.

const formatX = (x: number): string => `${x} qxmin`;
const formatY = (y: number): string => `${y} qyusd`;

const POINT_TIPS = ['point inputs qa1', 'point inputs qa2', 'point inputs qa3'];
const MARK_TIPS = ['mark inputs qb1', 'mark inputs qb2'];
const MARKER_TIP = 'marker inputs qc1';

/** Two series, the second of one point; two marks; one marker. */
function line(): ReactElement {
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

const BAR_TIPS = ['non-busy inputs qd1', 'busy inputs qd2', 'non-busy inputs qd3', 'busy inputs qd4'];

function histogram(): ReactElement {
  return createElement(Histogram, {
    title: 'Gaps qx',
    bars: [
      { label: '0-5', nonBusy: { value: 2, tip: 'non-busy inputs qd1' }, busy: { value: 3, tip: 'busy inputs qd2' } },
      { label: '5-10', nonBusy: { value: 4, tip: 'non-busy inputs qd3' }, busy: { value: 1, tip: 'busy inputs qd4' } },
    ],
  });
}

const money = (n: number): Money => ({ point: n, low: n, high: n });
const COST_INPUTS = 'cost inputs qe1';

function costGraph(): ReactElement {
  return createElement(CostGraph, { windowMinutes: 60, read: money(0.05), write: money(1), awayMinutes: 20, inputs: COST_INPUTS });
}

/** Requests on the 1-hour window, 30 minutes apart. */
function timelineRequests(count: number): TimelineRequest[] {
  return Array.from({ length: count }, (_, k) => ({ ts: T0 + k * 30 * MIN, window: '1h' }));
}

function timeline(count: number): ReactElement {
  return createElement(RequestTimeline, { requests: timelineRequests(count), awayMinutes: 10 });
}

// The Replay charts, over the fixtures replayScreen.test.ts uses.

function replay() {
  return replayHistory([session([req('msg_1', T0, { write1h: PREFIX }), req('msg_2', T0 + 10 * MIN, { read: PREFIX })])], PRICES);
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

function histogramChart(): ReactElement {
  const closed = [
    { end: T0 + 10 * MIN, durationMs: 10 * MIN, busy: false },
    { end: T0 + 60 * MIN, durationMs: 20 * MIN, busy: true },
  ];
  return createElement(HistogramChart, { charts: buildCharts(closed, [{ prefix: PREFIX, model: REPLAY_MODEL }], PRICES) });
}

function breakEvenChart(): ReactElement {
  const { charts, median } = chartsOf(nonBusyGaps());
  return createElement(BreakEvenChart, { charts: { ...charts, awayMarks: [10, 60, 200] }, median });
}

function nextPingChart(): ReactElement {
  const { charts, median } = chartsOf(nonBusyGaps());
  return createElement(NextPingChart, { charts, median });
}

describe('line chart', () => {
  const rows: { what: string; tips: string[] }[] = [
    { what: "every point's inputs, in each series", tips: POINT_TIPS },
    { what: "every mark's inputs", tips: MARK_TIPS },
    { what: "the marker's inputs", tips: [MARKER_TIP] },
  ];

  it.each(rows)('reads $what in a table once Show details is pressed', async ({ tips }) => {
    const page = await open(carded(line()));

    await pressAll(page);

    expect(unread(page, tips)).toEqual([]);
  });

  // Demo: "hear each point's value and its inputs" (Ruling in the ledger: the value is formatY(y)).
  it("reads each point's value as the chart formats it in a table once Show details is pressed", async () => {
    const page = await open(carded(line()));

    await pressAll(page);

    expect(unread(page, ['-1 qyusd', '2 qyusd', '7 qyusd'])).toEqual([]);
  });

  it('reads a hover holding markup characters as text', async () => {
    const tip = `a < b & "c" 'd' <i>qf1</i>`;
    const chart = createElement(LineChart, { title: 'Line qx', series: [{ id: 's1', label: 'Series one', points: [{ x: 0, y: 1, tip }] }], formatX, formatY });
    const page = await open(carded(chart));

    await pressAll(page);

    expect(unread(page, [tip])).toEqual([]);
  });
});

describe('histogram', () => {
  it('reads the busy and the non-busy inputs of every bar in a table once Show details is pressed', async () => {
    const page = await open(carded(histogram()));

    await pressAll(page);

    expect(unread(page, BAR_TIPS)).toEqual([]);
  });
});

describe('cost graph', () => {
  it('reads its inputs in a table once Show details is pressed', async () => {
    const page = await open(carded(costGraph()));

    await pressAll(page);

    expect(unread(page, [COST_INPUTS])).toEqual([]);
  });

  it('reads the read and the write cost in a table once Show details is pressed', async () => {
    const page = await open(carded(costGraph()));

    await pressAll(page);

    expect(unread(page, ['$0.05', '$1.00'])).toEqual([]);
  });
});

describe('every chart', () => {
  const charts: { name: string; chart: () => ReactElement }[] = [
    { name: 'line chart', chart: line },
    { name: 'histogram', chart: histogram },
    { name: 'cost graph', chart: costGraph },
    { name: 'request timeline of 1 request', chart: () => timeline(1) },
    { name: 'request timeline of 3 requests', chart: () => timeline(3) },
    { name: 'request timeline of 100 requests', chart: () => timeline(100) },
    { name: 'cumulative cost chart', chart: () => createElement(CumulativeChart, { replay: replay() }) },
    { name: 'away-gap histogram chart', chart: histogramChart },
    { name: 'break-even chart', chart: breakEvenChart },
    { name: 'next-ping chart', chart: nextPingChart },
  ];

  it.each(charts)('reads every hover of the $name in a table once Show details is pressed', async ({ chart }) => {
    const hovers = svgHovers(renderToStaticMarkup(chart()));
    const page = await open(carded(chart()));

    await pressAll(page);

    expect({ hovers: hovers.length > 0, unread: unread(page, hovers) }).toEqual({ hovers: true, unread: [] });
  });
});

describe('before Show details', () => {
  const charts: { name: string; chart: () => ReactElement; tips: string[] }[] = [
    { name: 'line chart', chart: line, tips: [...POINT_TIPS, ...MARK_TIPS, MARKER_TIP] },
    { name: 'histogram', chart: histogram, tips: BAR_TIPS },
    { name: 'cost graph', chart: costGraph, tips: [COST_INPUTS] },
  ];

  it.each(charts)("keeps the $name's inputs out of every table until Show details is pressed", async ({ chart, tips }) => {
    const page = await open(carded(chart()));

    expect(readOut(page, tips)).toEqual([]);
  });
});

describe('on a screen', () => {
  it('reads every chart hover on the Replay screen in a table once each Show details control is pressed', async () => {
    const data = await screenData();
    const hovers = svgHovers(renderSeeded(data, createElement(Replay), NOW));
    const page = await open(createElement(Replay), data);

    await pressAll(page);

    expect({ hovers: hovers.length > 0, unread: unread(page, hovers) }).toEqual({ hovers: true, unread: [] });
  });

  it('reads every chart hover on the How it works screen in a table once each Show details control is pressed', async () => {
    const response: ReplayResponse = {
      logDir: '/logs/checked-here',
      found: true,
      replay: replayHistory([session([req('msg_1', T0, { write5m: 84_321 })])], PRICES),
      hook: { gaps: 0, unpricedGaps: 0, rows: [], inputs: { prices: {}, days: 1 } },
    };
    const data: [QueryKey, unknown][] = [[['replay'], response]];
    const hovers = svgHovers(renderSeeded(data, createElement(HowItWorks), NOW));
    stubMatchMedia();
    const page = await open(createElement(HowItWorks), data);
    // Counted before the press: a pressed control no longer reads Show details.
    const controls = page.places('show details').length;

    await pressAll(page);

    expect({ controls: controls > 0, hovers: hovers.length > 0, unread: unread(page, hovers) }).toEqual({
      controls: true,
      hovers: true,
      unread: [],
    });
  });
});

describe('ChartValues', () => {
  const COLUMNS = ['Minutes qg', 'Cost qg', 'Inputs qg'];

  function values(): ReactElement {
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

  it('reads every cell of its rows in a table once Show details is pressed', async () => {
    const page = await open(carded(values()));

    await pressAll(page);

    expect(unread(page, CELLS)).toEqual([]);
  });

  it('reads its column names in the table', async () => {
    const page = await open(carded(values()));

    await pressAll(page);

    expect(unread(page, COLUMNS)).toEqual([]);
  });

  it('keeps its rows out of every table until Show details is pressed', async () => {
    const page = await open(carded(values()));

    expect(readOut(page, CELLS)).toEqual([]);
  });

  it('keeps its shown values out of hidden or visually hidden elements', async () => {
    const page = await open(carded(values()));

    await pressAll(page);

    const around = page.around('row one inputs qg1');
    expect({ found: around.length > 0, hiding: around.filter(hides) }).toEqual({ found: true, hiding: [] });
  });
});

describe('mouse hovers', () => {
  it("keeps the marker's inputs in an SVG hover", () => {
    const hovers = svgHovers(renderToStaticMarkup(line()));

    expect(hovers.some((hover) => hover.includes(MARKER_TIP))).toBe(true);
  });

  it("keeps the cost graph's inputs in an SVG hover", () => {
    const hovers = svgHovers(renderToStaticMarkup(costGraph()));

    expect(hovers.some((hover) => hover.includes(COST_INPUTS))).toBe(true);
  });
});

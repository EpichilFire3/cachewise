import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Break } from '../core/breaks';
import { replayHistory } from '../core/replay';
import { buildCharts, type Charts, type ClosedAway, type MedianPrefix } from '../core/replayCharts';
import { buildSession, type RequestView, type SessionView } from '../core/sessions';
import { PARSER_VERSION, type ParsedFile, type RawRequest } from '../core/transcript';
import type { ReplayResponse } from '../server/app';
import { LineChart } from '../ui/components/LineChart';
import { CumulativeChart, OutlastChart } from '../ui/screens/ReplayCharts';
import { countOf, hoverWorking, inMode, triggersIn, workingsIn } from './chartTipsRig';
import { restoreStorage } from './displayModeRig';
import { assistant, HOUR, loadFixture, removeTempDirs, SEC, T0, type Files } from './jsonl';
import { MIN, policy, PREFIX, PRICES, REPLAY_MODEL, req, session } from './replayFixtures';

afterEach(async () => {
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

// Ticket #8: the replay, a session's start time and a line chart's x range on histories of any
// size. Inputs of 200,000 to 300,000 items, built without passing a large array as call arguments,
// so only the code under test can overflow the stack. PRICE: input 1 and output 5 per million,
// write 5m x1.25, write 1h x2, read x0.1, verified, checked 2026-11-30.

/** Building inputs of this size can pass the 5 s default on a slow machine (Ruling 7). */
const SCALE_MS = 60_000;

// AC1: 60,000 requests one minute apart on one timeline; 5 policies x 60,000 = 300,000 charges.
// msg_0 writes 1,000 tokens with a 1-hour TTL: 1,000 x 2 / 1e6 = 0.002 logged.
// Every later request reads 1,000 tokens: 1,000 x 0.1 / 1e6 = 0.0001; its window is 1 hour (Behaviour 9).
// actual and all 1-hour: 0.002 + 59,999 x 0.0001 = 6.0019.
// all 5-minute: cold 1,000 x 1.25 / 1e6 = 0.00125, then every 1-minute gap warm, reading the
// smaller prefix 1,000 and writing 0: 0.00125 + 5.9999 = 6.00115. Fixed pings and smart keep-warm
// run on the 5-minute window and no gap passes 5 minutes, so no ping: 6.00115 each.
// No caching: 60,000 x 1,000 prompt tokens at 1 per million = 60.
const REQUESTS = 60_000;
const TOKENS = 1_000;

function requestView(k: number): RequestView {
  const first = k === 0;
  const point = first ? 0.002 : 0.0001;
  return {
    ts: T0 + k * MIN,
    model: REPLAY_MODEL,
    stop: 'tool_use',
    badge: first ? 'cold' : 'warm',
    window: '1h',
    gapMs: first ? null : MIN,
    prevTs: first ? null : T0 + (k - 1) * MIN,
    logIndex: k,
    tokens: { input: 0, read: first ? 0 : TOKENS, write5m: 0, write1h: first ? TOKENS : 0, writeUnsplit: 0, output: 0 },
    cost: { point, low: point, high: point },
    rewrite: null,
  };
}

function manyRequests(): SessionView {
  // Every request is priced and the session has no run, so all four token sums are the same:
  // msg_0 writes TOKENS and each later request reads TOKENS.
  const tokens: RequestView['tokens'] = { input: 0, read: (REQUESTS - 1) * TOKENS, write5m: 0, write1h: TOKENS, writeUnsplit: 0, output: 0 };
  return {
    id: 'sess-large',
    folder: '-home-u-proj-a',
    project: 'proj-a',
    projectPath: '/home/u/proj-a',
    title: null,
    startTs: T0,
    forkedFrom: null,
    requestCount: REQUESTS,
    timelines: [{ segment: 0, requests: Array.from({ length: REQUESTS }, (_, k) => requestView(k)) }],
    compactionCalls: [],
    subagents: [],
    awayGaps: [],
    cost: { point: 6.0019, low: 6.0019, high: 6.0019 },
    unpriced: 0,
    inputs: { tokens, pricedTokens: tokens, priced: REQUESTS, unpriced: 0, own: { tokens, pricedTokens: tokens }, prices: PRICES },
    prices: PRICES,
  };
}

describe('replayHistory on a large history', () => {
  it(
    'returns every policy total and the no-caching total for a replay of 300,000 charges',
    () => {
      const view = manyRequests();

      const result = replayHistory([view], PRICES);

      expect({
        ...Object.fromEntries(result.policies.map((p) => [p.id, p.total.point])),
        noCaching: result.noCaching.total.point,
      }).toEqual({
        actual: expect.closeTo(6.0019, 6),
        all5m: expect.closeTo(6.00115, 6),
        all1h: expect.closeTo(6.0019, 6),
        fixedPings: expect.closeTo(6.00115, 6),
        smartKeepWarm: expect.closeTo(6.00115, 6),
        noCaching: expect.closeTo(60, 6),
      });
    },
    SCALE_MS,
  );

  it(
    'ends the cumulative series of a 300,000-charge replay at the actual total',
    () => {
      const view = manyRequests();

      const result = replayHistory([view], PRICES);

      const last = result.cumulative.at(-1);
      expect(last?.costs.actual).toBeCloseTo(6.0019, 6);
    },
    SCALE_MS,
  );

  // Behaviour 16: pings at 4.5, 9, ... minutes until the next request. 4.5 minutes = 270,000 ms;
  // a gap of 1,350,001 minutes = 81,000,060,000 ms holds pings k = 1 to 300,000 (k x 270,000 ms
  // below the gap) and not k = 300,001 (81,000,270,000 ms).
  it(
    'sends 300,000 fixed pings in one request gap of 1,350,001 minutes',
    () => {
      const view = session([req('msg_1', T0, { write1h: PREFIX }), req('msg_2', T0 + 1_350_001 * MIN, { read: PREFIX })]);

      const result = replayHistory([view], PRICES);

      expect(policy(result, 'fixedPings').pings).toBe(300_000);
    },
    SCALE_MS,
  );
});

// AC2 through the API, on a synthetic log folder (Ruling 3) priced from the shipped price file
// (Ruling 5): claude-sonnet-5-5 input 2 per million, write 1h x2, read x0.05 (ticket #15).
// msg_0: 1,000 x 2 x 2 / 1e6 = 0.004; each of 59,999 reads: 1,000 x 2 x 0.05 / 1e6 = 0.0001.
// actual: 0.004 + 5.9999 = 6.0039.
function largeLogFolder(): Files {
  const lines = Array.from({ length: REQUESTS }, (_, k) =>
    assistant({
      id: `msg_${k}`,
      at: T0 + k * MIN,
      model: 'claude-sonnet-5-5',
      usage: k === 0 ? { write1h: TOKENS } : { read: TOKENS },
    }),
  );
  return { 'proj-a/sess-1.jsonl': lines.map((line) => `${line}\n`).join('') };
}

describe('GET /api/replay on a large log folder', () => {
  it(
    'answers 200 with the actual total for a log folder of 60,000 requests',
    async () => {
      const loaded = await loadFixture(largeLogFolder());

      const response = await loaded.app.request('/api/replay');

      const body = (await response.json()) as ReplayResponse;
      expect({ status: response.status, actual: body.replay.policies.find((p) => p.id === 'actual')?.total.point }).toEqual({
        status: 200,
        actual: expect.closeTo(6.0039, 6),
      });
    },
    SCALE_MS,
  );
});

/**
 * Whether the chart is drawn, and the tooltips a hover of its first and its last ten triggers opens in Regular, read on
 * the fake page of displayModeRig.ts: with 150,000 dots, a hover of every trigger would not finish. The zones, at most a
 * handful, are drawn together before or after the dots.
 */
function endHovers(build: () => Promise<ReactElement>): Promise<{ drawn: boolean; opened: string[] }> {
  return inMode('regular', build, async (page) => {
    const all = triggersIn(page.root);
    const opened: string[] = [];
    for (const trigger of [...all.slice(0, 10), ...all.slice(-10)]) {
      const tip = await hoverWorking(trigger);
      if (tip !== null) opened.push(tip);
    }
    return { drawn: countOf(page.root, 'svg') > 0, opened };
  });
}

// Ruling 6: 300,000 closed away gaps of 1 to 480 minutes, every other one busy, so 150,000
// non-busy gaps, all inside the 8 hours of the time axis; 300,000 priced prefixes of PREFIX.
const AWAY_GAPS = 300_000;

/** The same gaps as breaks, `count` of them. */
function largeBreaks(count: number): Break[] {
  return Array.from({ length: count }, (_, k) => ({
    end: T0 + (k + 1) * 9 * HOUR,
    durationMs: ((k % 480) + 1) * MIN,
    busy: k % 2 === 1,
    isColdReturn: false,
    tokens: 0,
    session: 'sess-large',
  }));
}

/** How many marks the markup draws: the elements ChartTips gives a tip. */
function marksIn(markup: string): number {
  let count = 0;
  for (let at = markup.indexOf(' data-tip="'); at >= 0; at = markup.indexOf(' data-tip="', at + 1)) count += 1;
  return count;
}

function largeCharts(): { charts: Charts; median: MedianPrefix } {
  const closed: ClosedAway[] = Array.from({ length: AWAY_GAPS }, (_, k) => ({
    end: T0 + (k + 1) * 9 * HOUR,
    durationMs: ((k % 480) + 1) * MIN,
    busy: k % 2 === 1,
  }));
  const priced = Array.from({ length: AWAY_GAPS }, () => ({ prefix: PREFIX, model: REPLAY_MODEL }));
  const charts = buildCharts(closed, priced, PRICES);
  if (charts.median === null) throw new Error('the charts carry no median prefix');
  return { charts, median: charts.median };
}

describe('Replay charts on a large history', () => {
  it(
    'draws every policy line on the cumulative chart of a 300,000-charge replay',
    () => {
      const result = replayHistory([manyRequests()], PRICES);

      const markup = renderToStaticMarkup(createElement(CumulativeChart, { replay: result }));

      expect(result.policies.filter((p) => !markup.includes(p.label)).map((p) => p.id)).toEqual([]);
    },
    SCALE_MS,
  );

  // Spec e4 Behaviour 17: "The chart draws one dot per break, busy ones included".
  it(
    'draws a dot for each of 300,000 breaks on the outlast chart',
    () => {
      const markup = renderToStaticMarkup(createElement(OutlastChart, { breaks: largeBreaks(AWAY_GAPS) }));

      expect(marksIn(markup)).toBeGreaterThanOrEqual(AWAY_GAPS);
    },
    SCALE_MS,
  );

  // Ticket #93 Behaviour 6: "A tooltip exists only on a rounded figure", and a dot shows none. The first and the last
  // break are cold returns, so that a dot with tokens is among the ends whichever way the dots are drawn.
  it(
    'opens no tooltip on the zones chart with 150,000 breaks',
    async () => {
      const { charts, median } = largeCharts();
      const count = AWAY_GAPS / 2;
      const breaks = largeBreaks(count).map((b, k) => (k === 0 || k === count - 1 ? { ...b, busy: false, isColdReturn: true, tokens: PREFIX } : b));

      const found = await endHovers(async () => createElement((await import('../ui/screens/ReplayCharts')).ZonesChart, { charts, breaks, median }));

      expect(found).toEqual({ drawn: true, opened: [] });
    },
    SCALE_MS,
  );

  // The value of a ping is one estimate with no tokens and no range, so no point has a tooltip.
  it(
    'opens no tooltip on the next-ping chart of 150,000 non-busy away gaps',
    async () => {
      const { charts } = largeCharts();
      const chart = async (): Promise<ReactElement> => createElement((await import('../ui/screens/ReplayCharts')).NextPingChart, { charts });

      const found = await inMode('regular', chart, async (page) => ({ drawn: page.markup().includes('<svg'), opened: (await workingsIn(page.root)).filter((tip) => tip !== null) }));

      expect(found).toEqual({ drawn: true, opened: [] });
    },
    SCALE_MS,
  );

  it('draws the cumulative chart of an empty history without error', () => {
    const result = replayHistory([], PRICES);

    expect(() => renderToStaticMarkup(createElement(CumulativeChart, { replay: result }))).not.toThrow();
  });
});

// AC3a: the session's start time is its first request's time (Ruling 2).
function rawRequest(ts: number): RawRequest {
  return { ts, model: REPLAY_MODEL, input: 10, read: 0, write5m: 0, write1h: 0, writeUnsplit: 0, output: 0, stop: 'tool_use', segment: 0 };
}

function parsedFile(requests: RawRequest[], lastTs: number): ParsedFile {
  return {
    parserVersion: PARSER_VERSION,
    requests,
    prompts: [],
    scheduleCalls: [],
    tasks: [],
    lastTs,
    firstTs: null,
    customTitle: null,
    generatedTitle: null,
    forkedFrom: null,
    cwds: [],
    counts: { linesRead: requests.length, skipped: 0, otherUser: 0, orphanNotifications: 0, unsplitWrites: 0 },
    compactions: [],
  };
}

describe('buildSession on a large history', () => {
  it(
    'takes the start time of a session of 200,000 requests from its first request',
    () => {
      const requests = Array.from({ length: 200_000 }, (_, k) => rawRequest(T0 + k * SEC));
      const parsed = parsedFile(requests, T0 + 199_999 * SEC);

      const { view } = buildSession('sess-large', 'proj-a', parsed, [], PRICES);

      expect(view.startTs).toBe(T0);
    },
    SCALE_MS,
  );

  it('takes the start time of a one-request session from that request', () => {
    const parsed = parsedFile([rawRequest(T0 + 7 * SEC)], T0 + 7 * SEC);

    const { view } = buildSession('sess-one', 'proj-a', parsed, [], PRICES);

    expect(view.startTs).toBe(T0 + 7 * SEC);
  });
});

describe('LineChart on a large series', () => {
  it(
    'draws a line chart of 200,000 points without error',
    () => {
      const series = [
        {
          id: 's1',
          label: 'Series one',
          points: Array.from({ length: 200_000 }, (_, k) => ({ x: k, y: k % 7, tip: `tip ${k}` })),
        },
      ];
      const formatX = (x: number) => `${x} min`;
      const formatY = (y: number) => `${y} usd`;

      expect(() => renderToStaticMarkup(createElement(LineChart, { title: 'Line', series, formatX, formatY }))).not.toThrow();
    },
    SCALE_MS,
  );
});

// Pure: re-prices every cache timeline in the loaded history under each policy (spec Behaviour 13 to 18).
import {
  fixedPingCount,
  insertSorted,
  MIN_HISTORY,
  PING_EVERY_MS,
  penalty,
  pingCost,
  pingTokens,
  prefixOf,
  returnProbability,
  staysWarm,
  WINDOW_MS,
} from './keepWarm';
import { addMoney, NO_MONEY, priceOf, priceRequest, type Money, type PriceFile, type Tokens, type Window } from './pricing';
import { breaksOf, type Break } from './breaks';
import type { HowItWorks } from './howItWorks';
import { buildCharts, pickMedian, type Charts, type ClosedAway, type MedianPrefix } from './replayCharts';
import { addCostInputs, costInputs, NO_INPUTS, type CostInputs, type RequestView, type SessionView } from './sessions';

export type PolicyId = 'actual' | 'all5m' | 'all1h' | 'fixedPings' | 'smartKeepWarm';

export const POLICY_LABELS: Record<PolicyId, string> = {
  actual: 'Actual',
  all5m: 'All 5-minute',
  all1h: 'All 1-hour',
  fixedPings: 'Fixed 4.5-minute pings',
  smartKeepWarm: 'Smart keep-warm',
};

export interface PolicyResult {
  id: PolicyId;
  label: string;
  total: Money;
  pings: number;
  /** The requests and pings the total is made of, for its hover. */
  inputs: CostInputs;
}

export type SettingId = 'subagentsOn1h' | 'mainOn1h';

/** A Claude Code setting that moves part of the history to the 1-hour window, priced as a policy row but kept out of `policies`: it is no line of the cumulative chart. */
export interface SettingResult {
  id: SettingId;
  label: string;
  total: Money;
  inputs: CostInputs;
  /** The text a person could put in their own Claude Code settings; cachewise never reads or writes that file. */
  setting: string;
  /** What else the setting covers besides the timelines re-priced here; null when it covers nothing more. */
  covers: string | null;
  minVersion: string;
}

export interface CumulativePoint {
  ts: number;
  /** Point figures, money only. */
  costs: Record<PolicyId, number>;
  /** The requests and pings each cost sums up to this time, for its hover. */
  inputs: Record<PolicyId, CostInputs>;
}

export interface ReplayResult {
  policies: PolicyResult[];
  /** The two settings rows, shown beside the policies. */
  settings: SettingResult[];
  /** Every prompt token priced as uncached input, for the no-caching sentence and the Totals row: not a policy. */
  noCaching: { total: Money; inputs: CostInputs };
  cumulative: CumulativePoint[];
  charts: Charts;
  /** Every break of the loaded history, busy ones included: what the zones and the outlast chart draw as dots and their sentences count. */
  breaks: Break[];
  /** What a verdict says it rests on: the breaks (away gaps that have ended, busy ones included) and the sessions of the loaded history. */
  counts: { breaks: number; sessions: number };
  /** null: no priced request in the history. */
  howItWorks: HowItWorks | null;
}

/** A request or a ping, as one line of a policy's bill. */
interface Charge {
  ts: number;
  model: string;
  tokens: Tokens;
  /** null: the model has no price-file entry. */
  cost: Money | null;
}

interface GapPlan {
  pings: number;
  warm: boolean;
}

interface Gap {
  /** The request buildSession measured the gap from: its predecessor in log order, at the next request's prevTs. */
  from: RequestView;
  durationMs: number;
  /** from.ts + durationMs, not the next request's ts, which runs earlier when the log's timestamps run backwards. */
  end: number;
  /** Start of the non-busy away gap this request gap begins inside; null for every other request gap. */
  awayStart: number | null;
  smart: GapPlan;
}

interface Line {
  /** A session's own timeline, a fork's excluded: what the main conversation setting covers. */
  isMain: boolean;
  /** In log order, the order buildSession measures request gaps in. */
  requests: RequestView[];
  /** gaps[i] lies between requests[i] and requests[i + 1]. */
  gaps: Gap[];
}

interface Spec {
  window: Window;
  plan: (gap: Gap) => GapPlan;
}

const SPECS: Record<Exclude<PolicyId, 'actual'>, Spec> = {
  all5m: { window: '5m', plan: (gap) => ({ pings: 0, warm: staysWarm(gap.durationMs, '5m') }) },
  all1h: { window: '1h', plan: (gap) => ({ pings: 0, warm: staysWarm(gap.durationMs, '1h') }) },
  fixedPings: { window: '5m', plan: (gap) => ({ pings: fixedPingCount(gap.durationMs), warm: true }) },
  smartKeepWarm: { window: '5m', plan: (gap) => gap.smart },
};

const SETTING_MIN_VERSION = '2.1.242';

const SETTINGS: { id: SettingId; label: string; setting: string; covers: string | null; isRepriced: (line: Line) => boolean }[] = [
  {
    id: 'subagentsOn1h',
    label: 'Everything but the main conversation on the 1-hour window',
    setting: '"subagentPromptCacheTtl": "1h"',
    covers: 'subagents, forks, compaction, workflows and session titles',
    isRepriced: (line) => !line.isMain,
  },
  { id: 'mainOn1h', label: 'Main conversation on the 1-hour window', setting: '"promptCacheTtl": "1h"', covers: null, isRepriced: (line) => line.isMain },
];

const COLD: GapPlan = { pings: 0, warm: false };

/** Each timeline with the request gaps the Session detail shows; away gaps exist only on a session's own timelines. */
function buildLines(sessions: SessionView[]): Line[] {
  const lines: Line[] = [];
  const add = (byTime: RequestView[], awayGaps: SessionView['awayGaps'], isMain: boolean) => {
    const requests = [...byTime].sort((a, b) => a.logIndex - b.logIndex);
    const gaps = requests.flatMap((to, i): Gap[] => {
      const from = requests[i - 1];
      // Only the first request in log order has no gap; it is the timeline's first, and cold (Behaviour 15).
      if (!from || to.gapMs === null) return [];
      const away = awayGaps.find((g) => !g.busy && g.start <= from.ts && (g.end === null || from.ts < g.end));
      return [{ from, durationMs: to.gapMs, end: from.ts + to.gapMs, awayStart: away ? away.start : null, smart: COLD }];
    });
    lines.push({ isMain, requests, gaps });
  };
  for (const s of sessions) {
    for (const t of s.timelines) add(t.requests, s.awayGaps, s.forkedFrom === null);
    for (const run of s.subagents) for (const t of run.timelines) add(t.requests, [], false);
  }
  return lines;
}

export function closedAwayGaps(sessions: SessionView[]): ClosedAway[] {
  return sessions.flatMap((s) =>
    s.awayGaps.flatMap((g) => (g.end === null ? [] : [{ end: g.end, durationMs: g.end - g.start, busy: g.busy }])),
  );
}

/**
 * Smart keep-warm's plan for every gap, in time order so each gap sees only the gaps that had ended by its start
 * (walk-forward). A gap that ended exactly at the start is known by then: it is the request gap just before.
 */
function planSmartKeepWarm(lines: Line[], closed: ClosedAway[], prices: PriceFile): void {
  const gaps = lines.flatMap((l) => l.gaps).sort((a, b) => a.from.ts - b.from.ts);
  const away = { entries: closed.filter((g) => !g.busy).sort((a, b) => a.end - b.end), next: 0, sorted: [] as number[] };
  const other = {
    entries: gaps.filter((g) => g.awayStart === null).sort((a, b) => a.end - b.end),
    next: 0,
    sorted: [] as number[],
  };

  for (const gap of gaps) {
    for (let a = away.entries[away.next]; a && a.end <= gap.from.ts; a = away.entries[++away.next]) insertSorted(away.sorted, a.durationMs);
    for (let o = other.entries[other.next]; o && o.end <= gap.from.ts; o = other.entries[++other.next]) insertSorted(other.sorted, o.durationMs);
    const history = gap.awayStart === null ? other.sorted : away.sorted;
    const price = priceOf(prices, gap.from.model);
    const prefix = prefixOf(gap.from.tokens);
    let pings = 0;
    if (price && !staysWarm(gap.durationMs, '5m') && history.length >= MIN_HISTORY) {
      const worth = penalty(prefix, price);
      const cost = pingCost(prefix, price).point;
      const awayFor = gap.awayStart === null ? 0 : gap.from.ts - gap.awayStart;
      // Once a ping is not worth it, the rest of the request gap goes unpinged.
      while ((pings + 1) * PING_EVERY_MS < gap.durationMs && returnProbability(history, awayFor + (pings + 1) * PING_EVERY_MS) * worth > cost) pings++;
    }
    gap.smart = { pings, warm: gap.durationMs <= pings * PING_EVERY_MS + WINDOW_MS['5m'] };
  }
}

/** What the log priced: the figure every Actual line and every timeline a setting leaves alone shares. */
const actualCharges = (requests: RequestView[]): Charge[] => requests.map((r) => ({ ts: r.ts, model: r.model, tokens: r.tokens, cost: r.cost }));

function charge(ts: number, model: string, tokens: Tokens, window: Window, prices: PriceFile): Charge {
  const price = priceOf(prices, model);
  return { ts, model, tokens, cost: price ? priceRequest(tokens, window, price) : null };
}

/** Re-prices one timeline: a warm request reads the smaller of the previous prefix and its own and writes the rest. */
function replayLine(line: Line, spec: Spec, prices: PriceFile, out: Charge[]): number {
  let pings = 0;
  let warm = false;
  let previousPrefix = 0;
  line.requests.forEach((r, i) => {
    const prefix = prefixOf(r.tokens);
    const read = warm ? Math.min(previousPrefix, prefix) : 0;
    const written = prefix - read;
    const tokens: Tokens = {
      input: r.tokens.input,
      read,
      write5m: spec.window === '5m' ? written : 0,
      write1h: spec.window === '1h' ? written : 0,
      writeUnsplit: 0,
      output: r.tokens.output,
    };
    out.push(charge(r.ts, r.model, tokens, spec.window, prices));
    const gap = line.gaps[i];
    if (!gap) return;
    const plan = spec.plan(gap);
    if (priceOf(prices, r.model)) {
      for (let n = 1; n <= plan.pings; n++) out.push(charge(r.ts + n * PING_EVERY_MS, r.model, pingTokens(prefix), '5m', prices));
      pings += plan.pings;
    }
    warm = plan.warm;
    previousPrefix = prefix;
  });
  return pings;
}

/** The median request on its cache timeline: the requests up to and including it, in time order. */
function howItWorksOf(median: MedianPrefix, request: RequestView, line: Line): HowItWorks {
  const byTime = [...line.requests].sort((a, b) => a.ts - b.ts);
  const upTo = byTime.slice(0, byTime.indexOf(request) + 1);
  return { ...median, window: request.window, requests: upTo.map((r) => ({ ts: r.ts, window: r.window })) };
}

const sumCost = (charges: Charge[]): Money => charges.reduce((sum, c) => (c.cost ? addMoney(sum, c.cost) : sum), NO_MONEY);

const SAMPLES = 240;
const ZERO_COSTS: Record<PolicyId, number> = { actual: 0, all5m: 0, all1h: 0, fixedPings: 0, smartKeepWarm: 0 };
const ZERO_INPUTS: Record<PolicyId, CostInputs> = {
  actual: NO_INPUTS,
  all5m: NO_INPUTS,
  all1h: NO_INPUTS,
  fixedPings: NO_INPUTS,
  smartKeepWarm: NO_INPUTS,
};

/** Each line's running total at evenly spaced times, so the chart stays small however long the history is. */
function sampleCumulative(bills: Record<PolicyId, Charge[]>, prices: PriceFile): CumulativePoint[] {
  const ids = Object.keys(bills) as PolicyId[];
  const all = ids.flatMap((id) => bills[id]);
  if (all.length === 0) return [];
  // Not Math.min(...array): spreading tens of thousands of charges overflows the call stack.
  const first = all.reduce((min, c) => Math.min(min, c.ts), Infinity);
  const last = all.reduce((max, c) => Math.max(max, c.ts), -Infinity);
  const times = Array.from({ length: SAMPLES + 1 }, (_, i) => first + ((last - first) * i) / SAMPLES);
  const points: CumulativePoint[] = times.map((ts) => ({ ts, costs: { ...ZERO_COSTS }, inputs: { ...ZERO_INPUTS } }));
  for (const id of ids) {
    const sorted = [...bills[id]].sort((a, b) => a.ts - b.ts);
    let next = 0;
    let running = 0;
    let inputs = NO_INPUTS;
    for (const point of points) {
      for (let c = sorted[next]; c && c.ts <= point.ts; c = sorted[++next]) {
        running += c.cost?.point ?? 0;
        inputs = addCostInputs(inputs, costInputs([c], prices));
      }
      point.costs[id] = running;
      point.inputs[id] = inputs;
    }
  }
  return points;
}

export function replayHistory(sessions: SessionView[], prices: PriceFile): ReplayResult {
  const lines = buildLines(sessions);
  const closed = closedAwayGaps(sessions);
  const breaks = breaksOf(sessions);
  planSmartKeepWarm(lines, closed, prices);
  const requests = lines.flatMap((l) => l.requests);

  const bills = {} as Record<PolicyId, Charge[]>;
  const pings = {} as Record<PolicyId, number>;
  // Actual sums the costs the pricing already attached to the logged tokens; it is never re-derived.
  bills.actual = actualCharges(requests);
  pings.actual = 0;
  for (const [id, spec] of Object.entries(SPECS) as [Exclude<PolicyId, 'actual'>, Spec][]) {
    bills[id] = [];
    pings[id] = lines.reduce((sum, line) => sum + replayLine(line, spec, prices, bills[id]), 0);
  }
  const noCachingBill = requests.map((r) => {
    const t = r.tokens;
    return charge(r.ts, r.model, { input: t.input + prefixOf(t), read: 0, write5m: 0, write1h: 0, writeUnsplit: 0, output: t.output }, '5m', prices);
  });

  const priced = lines.flatMap((line) => line.requests.filter((r) => r.cost).map((request) => ({ prefix: prefixOf(request.tokens), model: request.model, request, line })));
  const charts = buildCharts(closed, priced, prices);
  const middle = pickMedian(priced);
  const settings = SETTINGS.map(({ isRepriced, ...row }): SettingResult => {
    const charges = lines.flatMap((line): Charge[] => {
      if (!isRepriced(line)) return actualCharges(line.requests);
      const repriced: Charge[] = [];
      replayLine(line, SPECS.all1h, prices, repriced);
      return repriced;
    });
    return { ...row, minVersion: SETTING_MIN_VERSION, total: sumCost(charges), inputs: costInputs(charges, prices) };
  });
  return {
    settings,
    policies: (Object.entries(POLICY_LABELS) as [PolicyId, string][]).map(([id, label]) => ({ id, label, total: sumCost(bills[id]), pings: pings[id], inputs: costInputs(bills[id], prices) })),
    noCaching: { total: sumCost(noCachingBill), inputs: costInputs(noCachingBill, prices) },
    cumulative: sampleCumulative(bills, prices),
    charts,
    breaks,
    counts: { breaks: breaks.length, sessions: sessions.length },
    howItWorks: charts.median && middle ? howItWorksOf(charts.median, middle.request, middle.line) : null,
  };
}

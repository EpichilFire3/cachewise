// Pure: turns parsed files into the numbers the screens show. The server feeds it.
import { addMoney, NO_MONEY, priceOf, priceRequest, type Money, type ModelPrice, type PriceFile, type Window } from './pricing';
import { prefixOf } from './keepWarm';
import { compactionCallsOf, type CompactionCallEntry } from './compactionCalls';
import { rewriteOf, type Rewrite } from './rewrites';
import type { ParsedFile, RawRequest, StopReason, UserClass } from './transcript';

export type WakeCause = 'task notification' | 'subagent hand-back' | 'scheduled wakeup' | 'other';
export type Badge = 'warm' | 'cold' | 'uncached';

export interface RequestView {
  ts: number;
  model: string;
  stop: StopReason;
  badge: Badge;
  window: Window;
  /** Absent or false when no write on the timeline up to this request recorded a window: `window` is then the 1-hour fallback of the arithmetic, not a fact (Failure 24). */
  isWindowRecorded?: boolean;
  /** Gap since the previous request on the timeline, null for the first. */
  gapMs: number | null;
  /** Time of the request the gap is measured from, in log order; null for the first. */
  prevTs: number | null;
  /** Position on the timeline in log order, the order gapMs and prevTs are worked out in; requests are listed by time. */
  logIndex: number;
  tokens: { input: number; read: number; write5m: number; write1h: number; writeUnsplit: number; output: number };
  /** null: the model has no price-file entry. */
  cost: Money | null;
  /** Set when the request rewrote a prefix the request before it had cached; null otherwise, and for a first write. */
  rewrite: Rewrite | null;
  /** Labels from the log for the copy table; absent when the log does not carry them. */
  messageId?: string;
  requestId?: string;
  version?: string;
}

export interface TimelineView {
  segment: number;
  /** A compaction ended this segment, whether or not a request follows it; absent otherwise. */
  isCompacted?: true;
  requests: RequestView[];
}

export interface WakeupView {
  ts: number;
  cause: WakeCause;
}

export interface AwayGapView {
  start: number;
  /** null: no human prompt before the end of the log. */
  end: number | null;
  wakeups: WakeupView[];
  busy: boolean;
  overlapMs: number;
}

/** A subagent run's task, from the metadata file stored beside its transcript. */
export interface RunTask {
  description: string;
  agentType: string | null;
}

export interface RunView {
  id: string;
  /** null: no metadata file, or one with no description. */
  task: RunTask | null;
  timelines: TimelineView[];
  /** The estimated call of each compaction in the run whose numbers the log records. */
  compactionCalls: CompactionCallEntry[];
  requestCount: number;
  cost: Money;
  unpriced: number;
  /** The tokens of every request of the run, and of the priced ones alone, which are what `cost` prices. */
  inputs: CostInputs;
}

/** The session a fork was copied from. `session` is what names it; null when the source is not in the log folder (Failure 36). */
export interface ForkSource {
  id: string;
  session: { title: string | null; project: string; startTs: number | null } | null;
}

export interface SessionView {
  id: string;
  /** The log folder's name, which the server reads the transcript from; never shown. */
  folder: string;
  /** The project's name, which the history derives once over every project; buildSession starts it as the log folder's name. */
  project: string;
  /** The project's working folder, null when no session of its log folder records one. */
  projectPath: string | null;
  /** The latest custom title, else the latest generated one; null when the log has neither. */
  title: string | null;
  /** The first request, else the first timestamped entry; null when the log has no timestamped entry. */
  startTs: number | null;
  /** null: the session is no fork. The history fills in `session` once every session is built. */
  forkedFrom: ForkSource | null;
  /** The session ran in the VS Code extension; absent otherwise. */
  isVsCode?: true;
  requestCount: number;
  timelines: TimelineView[];
  /** The estimated call of each compaction in the session's own conversation whose numbers the log records. */
  compactionCalls: CompactionCallEntry[];
  subagents: RunView[];
  awayGaps: AwayGapView[];
  /** Own cost plus every subagent run's. */
  cost: Money;
  unpriced: number;
  /** The tokens of every request of the session and its runs, and of the priced ones alone, which are what `cost` prices. */
  inputs: CostInputs;
  /** Prices of the models this session used, for the hover. */
  prices: PriceFile;
}

/** Uncached input, reads, writes and output: every token a request, a run or a policy spent. */
export const tokenTotal = (t: RequestView['tokens']): number => t.input + t.read + t.write5m + t.write1h + t.writeUnsplit + t.output;

/** Every request of a session and of its subagent runs: the session's own timelines first, then each run's. */
export const sessionRequests = (s: Pick<SessionView, 'timelines' | 'subagents'>): RequestView[] =>
  [...s.timelines, ...s.subagents.flatMap((run) => run.timelines)].flatMap((t) => t.requests);

/** Every token of every request, and the tokens of the priced ones alone, which are what the dollars price (Behaviour 5). */
export interface TokenSums {
  tokens: RequestView['tokens'];
  pricedTokens: RequestView['tokens'];
}

/** What a cost is made of, for its hover: the priced request count, the token totals and the prices used. */
export interface CostInputs extends TokenSums {
  priced: number;
  unpriced: number;
  /** The tokens of the requests the owner made itself, a session's own without its subagent runs'; the same as the totals where nothing is rolled up. */
  own: TokenSums;
  prices: PriceFile;
}

const NO_TOKENS: RequestView['tokens'] = { input: 0, read: 0, write5m: 0, write1h: 0, writeUnsplit: 0, output: 0 };

const NO_SUMS: TokenSums = { tokens: NO_TOKENS, pricedTokens: NO_TOKENS };

export const NO_INPUTS: CostInputs = { priced: 0, unpriced: 0, ...NO_SUMS, own: NO_SUMS, prices: {} };

const addTokens = (x: RequestView['tokens'], y: RequestView['tokens']): RequestView['tokens'] => ({
  input: x.input + y.input,
  read: x.read + y.read,
  write5m: x.write5m + y.write5m,
  write1h: x.write1h + y.write1h,
  writeUnsplit: x.writeUnsplit + y.writeUnsplit,
  output: x.output + y.output,
});

const addSums = (a: TokenSums, b: TokenSums): TokenSums => ({ tokens: addTokens(a.tokens, b.tokens), pricedTokens: addTokens(a.pricedTokens, b.pricedTokens) });

export const addCostInputs = (a: CostInputs, b: CostInputs): CostInputs => ({
  priced: a.priced + b.priced,
  unpriced: a.unpriced + b.unpriced,
  ...addSums(a, b),
  own: addSums(a.own, b.own),
  prices: { ...a.prices, ...b.prices },
});

/** The inputs of the cost of these requests; only the prices of the models they used are kept. */
export function costInputs(requests: Pick<RequestView, 'model' | 'tokens' | 'cost'>[], prices: PriceFile): CostInputs {
  return requests.reduce<CostInputs>((sum, r) => {
    const price = priceOf(prices, r.model);
    const sums = { tokens: r.tokens, pricedTokens: r.cost ? r.tokens : NO_TOKENS };
    return addCostInputs(sum, { priced: r.cost ? 1 : 0, unpriced: r.cost ? 0 : 1, ...sums, own: sums, prices: price ? { [r.model]: price } : {} });
  }, NO_INPUTS);
}

export interface DerivedCounts {
  negativeGaps: number;
  wakeCauses: Record<WakeCause, number>;
}

export const WAKE_CAUSES: WakeCause[] = ['task notification', 'subagent hand-back', 'scheduled wakeup', 'other'];

const CAUSE_OF: Record<UserClass, WakeCause> = {
  human: 'other',
  task: 'task notification',
  handback: 'subagent hand-back',
  other: 'other',
};

function windowOf(request: RawRequest, lastWriteWindow: Window | null): Window {
  if (request.write5m > 0) return '5m';
  if (request.write1h > 0) return '1h';
  return lastWriteWindow ?? '1h';
}

/** `prev` is the request before it on its timeline, none for a first write or the first request after a compaction. */
function badgeOf(r: RawRequest, prev: RawRequest | undefined): Badge {
  const written = r.write5m + r.write1h + r.writeUnsplit;
  if (prev && prefixOf(prev) > 0 && r.read + written > 0) return r.read * 2 < prefixOf(prev) ? 'cold' : 'warm';
  if (r.read > 0) return 'warm';
  return written > 0 ? 'cold' : 'uncached';
}

interface Built {
  timelines: TimelineView[];
  compactionCalls: CompactionCallEntry[];
  cost: Money;
  unpriced: number;
  inputs: CostInputs;
  count: number;
  negativeGaps: number;
}

function buildTimelines(parsed: ParsedFile, prices: PriceFile): Built {
  const { requests } = parsed;
  const built: Built = { timelines: [], compactionCalls: [], cost: NO_MONEY, unpriced: 0, inputs: NO_INPUTS, count: requests.length, negativeGaps: 0 };
  // Gaps and the fallback window are worked out in log order: a timestamp that runs backwards gets gap 0 and is
  // counted in the parse report (Failure 44). Only then are the requests ordered by time for display (Behaviour 20).
  // A rewrite is compared with the request before it in the log even across a compaction.
  const windows: Window[] = [];
  const bySegment = new Map<number, RequestView[]>();
  let lastWriteWindow: Window | null = null;
  let segmentStart = 0;
  requests.forEach((r, i) => {
    const prev = requests[i - 1];
    const before = prev && prev.segment === r.segment ? prev : undefined;
    if (!before) {
      lastWriteWindow = null;
      segmentStart = i;
    }
    const window = windowOf(r, lastWriteWindow);
    windows.push(window);
    if (r.write5m + r.write1h > 0) lastWriteWindow = window;
    if (before && r.ts < before.ts) built.negativeGaps++;
    const price: ModelPrice | undefined = priceOf(prices, r.model);
    const cost = price ? priceRequest(r, window, price) : null;
    if (cost) built.cost = addMoney(built.cost, cost);
    else built.unpriced++;
    const prevWindow = windows[i - 1];
    const view: RequestView = {
      ts: r.ts,
      model: r.model,
      stop: r.stop,
      badge: badgeOf(r, before),
      window,
      isWindowRecorded: lastWriteWindow !== null,
      gapMs: before ? Math.max(0, r.ts - before.ts) : null,
      prevTs: before ? before.ts : null,
      logIndex: i - segmentStart,
      tokens: { input: r.input, read: r.read, write5m: r.write5m, write1h: r.write1h, writeUnsplit: r.writeUnsplit, output: r.output },
      cost,
      rewrite: prev && prevWindow ? rewriteOf(prev, r, prevWindow, window, price) : null,
      messageId: r.messageId,
      requestId: r.requestId,
      version: r.version,
    };
    const group = bySegment.get(r.segment);
    if (group) group.push(view);
    else bySegment.set(r.segment, [view]);
  });

  const compacted = new Set(parsed.compactions.map((c) => requests[c.before - 1]?.segment));
  for (const [segment, group] of [...bySegment].sort((a, b) => a[0] - b[0])) {
    built.timelines.push({ segment, ...(compacted.has(segment) && { isCompacted: true as const }), requests: group.sort((a, b) => a.ts - b.ts) });
  }
  built.inputs = costInputs(built.timelines.flatMap((t) => t.requests), prices);
  built.compactionCalls = compactionCallsOf(parsed.compactions, requests, windows, (model) => priceOf(prices, model));
  return built;
}

/** Merge intervals into sorted, disjoint ones, dropping empty and reversed ones. */
function mergeIntervals(intervals: [number, number][]): [number, number][] {
  const merged: [number, number][] = [];
  for (const [s, e] of intervals.sort((a, b) => a[0] - b[0])) {
    if (e <= s) continue;
    const last = merged[merged.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else merged.push([s, e]);
  }
  return merged;
}

// One pass over the sorted lists: openers, human prompts, wake causes and the merged task intervals only move
// forward, because a gap ends before the next opener and every gap starts at or after the one before it.
function buildAwayGaps(parsed: ParsedFile): AwayGapView[] {
  const requests = [...parsed.requests].sort((a, b) => a.ts - b.ts);
  const humans = parsed.prompts.filter((p) => p.cls === 'human').map((p) => p.ts).sort((a, b) => a - b);
  const causes = parsed.prompts.filter((p) => p.cls !== 'human').sort((a, b) => a.ts - b.ts);
  const tasks = mergeIntervals(parsed.tasks.map((t): [number, number] => [t.start, t.end ?? parsed.lastTs]));
  const firstSchedule = parsed.scheduleCalls.reduce((min, t) => Math.min(min, t), Infinity);
  const gaps: AwayGapView[] = [];
  let human = 0;
  let cause = 0;
  let task = 0;

  for (let i = 0; i < requests.length; i++) {
    const opener = requests[i];
    if (!opener || opener.stop !== 'end_turn') continue;
    while ((humans[human] ?? Infinity) <= opener.ts) human++;
    const end = humans[human] ?? null;
    const wakeups: WakeupView[] = [];
    let next = i + 1;
    for (; next < requests.length; next++) {
      const r = requests[next];
      if (!r || (end !== null && r.ts >= end)) break;
      while ((causes[cause]?.ts ?? Infinity) <= r.ts) cause++;
      const latest = causes[cause - 1];
      let label: WakeCause = latest && latest.ts > opener.ts ? CAUSE_OF[latest.cls] : 'other';
      if (label === 'other' && firstSchedule < r.ts) label = 'scheduled wakeup';
      wakeups.push({ ts: r.ts, cause: label });
    }
    const limit = end ?? parsed.lastTs;
    while ((tasks[task]?.[1] ?? Infinity) <= opener.ts) task++;
    let overlapMs = 0;
    for (let k = task; ; k++) {
      const t = tasks[k];
      if (!t || t[0] >= limit) break;
      overlapMs += Math.max(0, Math.min(t[1], limit) - Math.max(t[0], opener.ts));
    }
    gaps.push({ start: opener.ts, end, wakeups, busy: overlapMs > 0, overlapMs });
    i = next - 1;
  }
  return gaps;
}

function buildRun(id: string, task: RunTask | null, parsed: ParsedFile, prices: PriceFile): RunView & { negativeGaps: number } {
  const b = buildTimelines(parsed, prices);
  return { id, task, timelines: b.timelines, compactionCalls: b.compactionCalls, requestCount: b.count, cost: b.cost, unpriced: b.unpriced, inputs: b.inputs, negativeGaps: b.negativeGaps };
}

export function buildSession(
  id: string,
  project: string,
  parsed: ParsedFile,
  subagents: { id: string; parsed: ParsedFile; task?: RunTask | null }[],
  prices: PriceFile,
): { view: SessionView; counts: DerivedCounts } {
  const own = buildTimelines(parsed, prices);
  const runs = subagents.map((s) => buildRun(s.id, s.task ?? null, s.parsed, prices));
  const awayGaps = buildAwayGaps(parsed);
  const wakeCauses: Record<WakeCause, number> = { 'task notification': 0, 'subagent hand-back': 0, 'scheduled wakeup': 0, other: 0 };
  for (const g of awayGaps) for (const w of g.wakeups) wakeCauses[w.cause]++;

  const models = new Set([...parsed.requests, ...subagents.flatMap((s) => s.parsed.requests)].map((r) => r.model));
  const used: PriceFile = {};
  for (const m of models) {
    const p = priceOf(prices, m);
    if (p) used[m] = p;
  }
  const first = parsed.requests.reduce((min, r) => Math.min(min, r.ts), Infinity);
  const view: SessionView = {
    id,
    folder: project,
    project,
    projectPath: null,
    title: parsed.customTitle ?? parsed.generatedTitle ?? null,
    ...(parsed.isVsCode && { isVsCode: true as const }),
    startTs: Number.isFinite(first) ? first : parsed.firstTs,
    forkedFrom: parsed.forkedFrom === null ? null : { id: parsed.forkedFrom, session: null },
    requestCount: own.count,
    timelines: own.timelines,
    compactionCalls: own.compactionCalls,
    subagents: runs.map(({ negativeGaps: _n, ...run }) => run),
    awayGaps,
    cost: runs.reduce((sum, r) => addMoney(sum, r.cost), own.cost),
    unpriced: runs.reduce((sum, r) => sum + r.unpriced, own.unpriced),
    inputs: { ...runs.reduce((sum, r) => addCostInputs(sum, r.inputs), own.inputs), own: { tokens: own.inputs.tokens, pricedTokens: own.inputs.pricedTokens } },
    prices: used,
  };
  const negativeGaps = runs.reduce((sum, r) => sum + r.negativeGaps, own.negativeGaps);
  return { view, counts: { negativeGaps, wakeCauses } };
}

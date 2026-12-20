// The replay's two computed charts: the zones of what to do for a gap this long, and the value of the next ping.
import { fixedPingCount, MIN_HISTORY, MINUTE, PING_EVERY_MS, penalty, pingCost, returnProbability, staysWarm, WINDOW_MS } from './keepWarm';
import { priceOf, priceRequest, type ModelPrice, type Money, type PriceFile, type Tokens, type Window } from './pricing';

/** An away gap that ended in a human prompt; an open one is used nowhere. */
export interface ClosedAway {
  /** When the human prompt ended it. */
  end: number;
  durationMs: number;
  busy: boolean;
}

/** The request at the median prefix of the loaded history; both curves price its prefix. */
export interface MedianPrefix {
  tokens: number;
  model: string;
  price: ModelPrice;
}

/** The cheapest thing to do about a gap, in the order that wins a tie. */
export type ZoneAction = 'nothing' | 'cold' | 'oneHour' | 'pings';

const ZONE_ACTIONS: ZoneAction[] = ['nothing', 'cold', 'oneHour', 'pings'];

/** A stretch of gap lengths, from `fromMin` (exclusive, except at 0) to `toMin` (inclusive), over which one action is cheapest. */
export interface Zone {
  action: ZoneAction;
  fromMin: number;
  toMin: number;
  /** The lowest and the highest point cost of one gap at the median prefix within the zone; equal when the cost does not change. */
  costs: [number, number];
  /** The fewest and the most pings the fixed-ping policy sends within the zone. */
  pings: [number, number];
  /** A ping zone only: the cheapest choices along it that need no pings, in order. */
  without: ZoneAction[];
}

export interface NextPingPoint {
  minutes: number;
  /** P that the away gap ends within the next 5 minutes, given it has lasted this long. */
  probability: number;
  /** P x penalty - ping cost. */
  value: number;
}

export interface Charts {
  /** null: no priced request in the history. */
  median: MedianPrefix | null;
  /** Empty without a median prefix. */
  zones: Zone[];
  /** Empty with fewer than 30 non-busy away gaps: smart keep-warm sends no ping then. */
  nextPing: NextPingPoint[];
  nonBusyCount: number;
  pingCost: number;
  penalty: number;
}

const CURVE_MINUTES = 8 * 60;

export const prefixTokens = (field: 'read' | 'write5m' | 'write1h', prefix: number): Tokens => ({
  input: 0,
  read: 0,
  write5m: 0,
  write1h: 0,
  writeUnsplit: 0,
  output: 0,
  [field]: prefix,
});

/** What a prefix costs read, written on `window`, and the write less the read: the extra a cold cache costs over a warm one. */
export function priceWriteOverRead(prefix: number, window: Window, price: ModelPrice): { read: Money; write: Money; extra: Money } {
  const read = priceRequest(prefixTokens('read', prefix), window, price);
  const write = priceRequest(prefixTokens(window === '5m' ? 'write5m' : 'write1h', prefix), window, price);
  return { read, write, extra: { point: write.point - read.point, low: write.low - read.low, high: write.high - read.high } };
}

/** The request at the median prefix, which the charts and the How it works screen both start from. */
export function pickMedian<T extends { prefix: number }>(priced: T[]): T | undefined {
  return [...priced].sort((a, b) => a.prefix - b.prefix)[priced.length >> 1];
}

/** The median of the priced requests' prefixes, with the model of the request that sits there. */
function medianOf(priced: { prefix: number; model: string }[], prices: PriceFile): MedianPrefix | null {
  const middle = pickMedian(priced);
  const price = middle && priceOf(prices, middle.model);
  return middle && price ? { tokens: middle.prefix, model: middle.model, price } : null;
}

const CURVE_MS = CURVE_MINUTES * MINUTE;

/** Every length at which a cost of one gap can change, each the last length of the stretch before it: the end of each window and every step of the fixed pings. */
const ZONE_EDGES_MS = [
  ...new Set([WINDOW_MS['5m'], WINDOW_MS['1h'], ...Array.from({ length: Math.floor(CURVE_MS / PING_EVERY_MS) - 1 }, (_, i) => (i + 2) * PING_EVERY_MS), CURVE_MS]),
].sort((a, b) => a - b);

/**
 * The lower envelope of the three costs of one gap at a prefix: letting it go cold on the 5-minute window (still warm up to 5 minutes), the
 * 1-hour window, and fixed pings. Each cost is constant between two edges and a stretch includes its last length, so every edge is an exact
 * length where the cheapest changes. A tie goes to the earliest of ZONE_ACTIONS.
 */
export function buildZones(read: number, written5m: number, written1h: number, ping: number): Zone[] {
  const zones: Zone[] = [];
  let from = 0;
  for (const edge of ZONE_EDGES_MS) {
    const costs: Record<ZoneAction, number> = {
      nothing: staysWarm(edge, '5m') ? read : Infinity,
      cold: staysWarm(edge, '5m') ? Infinity : written5m,
      oneHour: staysWarm(edge, '1h') ? read : written1h,
      pings: read + fixedPingCount(edge) * ping,
    };
    const cheapest = (actions: ZoneAction[]): ZoneAction => actions.reduce((best, a) => (costs[a] < costs[best] ? a : best));
    const action = cheapest(ZONE_ACTIONS);
    const noPing = cheapest(['nothing', 'cold', 'oneHour']);
    // Only a ping zone sends pings; the count the other actions would have paid for is no part of what they cost.
    const pings = action === 'pings' ? fixedPingCount(edge) : 0;
    const last = zones.at(-1);
    if (last?.action === action) {
      last.toMin = edge / MINUTE;
      last.costs = [Math.min(last.costs[0], costs[action]), Math.max(last.costs[1], costs[action])];
      last.pings = [Math.min(last.pings[0], pings), Math.max(last.pings[1], pings)];
      if (action === 'pings' && last.without.at(-1) !== noPing) last.without.push(noPing);
    } else {
      zones.push({ action, fromMin: from / MINUTE, toMin: edge / MINUTE, costs: [costs[action], costs[action]], pings: [pings, pings], without: action === 'pings' ? [noPing] : [] });
    }
    from = edge;
  }
  return zones;
}

export function buildCharts(closed: ClosedAway[], priced: { prefix: number; model: string }[], prices: PriceFile): Charts {
  const median = medianOf(priced, prices);
  const nonBusy = closed.filter((g) => !g.busy).map((g) => g.durationMs).sort((a, b) => a - b);
  const minutes = Array.from({ length: CURVE_MINUTES + 1 }, (_, m) => m);
  const charts: Charts = {
    median,
    zones: [],
    nextPing: [],
    nonBusyCount: nonBusy.length,
    pingCost: 0,
    penalty: 0,
  };
  if (!median) return charts;

  const { tokens: prefix, price } = median;
  const read = priceRequest(prefixTokens('read', prefix), '5m', price).point;
  const written5m = priceRequest(prefixTokens('write5m', prefix), '5m', price).point;
  const written1h = priceRequest(prefixTokens('write1h', prefix), '1h', price).point;
  const ping = pingCost(prefix, price).point;
  charts.pingCost = ping;
  charts.penalty = penalty(prefix, price);
  charts.zones = buildZones(read, written5m, written1h, ping);
  if (nonBusy.length >= MIN_HISTORY) {
    charts.nextPing = minutes.map((m) => {
      const probability = returnProbability(nonBusy, m * MINUTE);
      return { minutes: m, probability, value: probability * charts.penalty - ping };
    });
  }
  return charts;
}

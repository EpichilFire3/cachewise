// The replay's three charts: the away-gap histogram, the break-even curve and the value of the next ping.
import { fixedPingCount, MIN_HISTORY, MINUTE, penalty, pingCost, returnProbability, staysWarm } from './keepWarm';
import { priceOf, priceRequest, type ModelPrice, type Money, type PriceFile, type Tokens, type Window } from './pricing';

/** An away gap that ended in a human prompt; an open one is used nowhere. */
export interface ClosedAway {
  /** When the human prompt ended it. */
  end: number;
  durationMs: number;
  busy: boolean;
}

export interface HistogramBin {
  fromMin: number;
  /** null: no upper edge. */
  toMin: number | null;
  nonBusy: number;
  busy: number;
}

/** The request at the median prefix of the loaded history; both curves price its prefix. */
export interface MedianPrefix {
  tokens: number;
  model: string;
  price: ModelPrice;
}

export interface BreakEvenPoint {
  minutes: number;
  /** Pings the fixed-ping policy sends in a gap this long. */
  pings: number;
  warm5m: boolean;
  fiveMinute: number;
  warm1h: boolean;
  oneHour: number;
  fixedPings: number;
}

export interface NextPingPoint {
  minutes: number;
  /** P that the away gap ends within the next 5 minutes, given it has lasted this long. */
  probability: number;
  /** P x penalty - ping cost. */
  value: number;
}

export interface Charts {
  histogram: HistogramBin[];
  /** null: no priced request in the history. */
  median: MedianPrefix | null;
  breakEven: BreakEvenPoint[];
  /** Lengths in minutes of the closed non-busy away gaps within the curve's range. */
  awayMarks: number[];
  awayBeyondRange: number;
  /** Empty with fewer than 30 non-busy away gaps: smart keep-warm sends no ping then. */
  nextPing: NextPingPoint[];
  nonBusyCount: number;
  pingCost: number;
  penalty: number;
}

const CURVE_MINUTES = 8 * 60;
const BIN_EDGES_MIN = [0, 1, 2, 5, 10, 20, 30, 60, 120, 240, 480];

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

function buildHistogram(closed: ClosedAway[]): HistogramBin[] {
  const bins: HistogramBin[] = BIN_EDGES_MIN.map((fromMin, i) => ({ fromMin, toMin: BIN_EDGES_MIN[i + 1] ?? null, nonBusy: 0, busy: 0 }));
  for (const gap of closed) {
    const minutes = gap.durationMs / MINUTE;
    const bin = bins.findLast((b) => minutes >= b.fromMin);
    if (bin) bin[gap.busy ? 'busy' : 'nonBusy']++;
  }
  return bins;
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

export function buildCharts(closed: ClosedAway[], priced: { prefix: number; model: string }[], prices: PriceFile): Charts {
  const median = medianOf(priced, prices);
  const nonBusy = closed.filter((g) => !g.busy).map((g) => g.durationMs).sort((a, b) => a - b);
  const minutes = Array.from({ length: CURVE_MINUTES + 1 }, (_, m) => m);
  const marks = nonBusy.map((ms) => ms / MINUTE);
  const charts: Charts = {
    histogram: buildHistogram(closed),
    median,
    breakEven: [],
    awayMarks: marks.filter((m) => m <= CURVE_MINUTES),
    awayBeyondRange: marks.filter((m) => m > CURVE_MINUTES).length,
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
  charts.breakEven = minutes.map((m) => {
    const gapMs = m * MINUTE;
    const pings = fixedPingCount(gapMs);
    const [warm5m, warm1h] = [staysWarm(gapMs, '5m'), staysWarm(gapMs, '1h')];
    return { minutes: m, pings, warm5m, fiveMinute: warm5m ? read : written5m, warm1h, oneHour: warm1h ? read : written1h, fixedPings: read + pings * ping };
  });
  if (nonBusy.length >= MIN_HISTORY) {
    charts.nextPing = minutes.map((m) => {
      const probability = returnProbability(nonBusy, m * MINUTE);
      return { minutes: m, probability, value: probability * charts.penalty - ping };
    });
  }
  return charts;
}

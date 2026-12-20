// The arithmetic shared by the replay's ping policies and its zones and next-ping charts.
import { priceRequest, type ModelPrice, type Money, type Tokens, type Window } from './pricing';

export const MINUTE = 60_000;
export const WINDOW_MS: Record<Window, number> = { '5m': 5 * MINUTE, '1h': 60 * MINUTE };
export const PING_EVERY_MS = 4.5 * MINUTE;
const PING_OUTPUT_TOKENS = 10;
/** A history with fewer entries than this gives no ping (spec Behaviour 17, Failure 45). */
export const MIN_HISTORY = 30;

/** Whether a request this long after the last one still finds a cache of this window alive: the window's last instant still counts. */
export const isWithin = (gapMs: number, windowMs: number): boolean => gapMs <= windowMs;

export const staysWarm = (gapMs: number, window: Window): boolean => isWithin(gapMs, WINDOW_MS[window]);

/** Fixed pings land at 4.5, 9, 13.5 ... minutes, those strictly before the next request: a 12-minute gap gets two. */
export const fixedPingCount = (gapMs: number): number => (staysWarm(gapMs, '5m') ? 0 : Math.ceil(gapMs / PING_EVERY_MS) - 1);

export const prefixOf = (t: Tokens): number => t.read + t.write5m + t.write1h + t.writeUnsplit;

/** A ping is a read of the last prefix plus a few output tokens. */
export const pingTokens = (prefix: number): Tokens => ({
  input: 0,
  read: prefix,
  write5m: 0,
  write1h: 0,
  writeUnsplit: 0,
  output: PING_OUTPUT_TOKENS,
});

export const pingCost = (prefix: number, price: ModelPrice): Money => priceRequest(pingTokens(prefix), '5m', price);

/** What a cold wake costs over a warm one: the 5-minute write rate over the read rate on the whole prefix. */
export const penalty = (prefix: number, price: ModelPrice): number =>
  ((price.write5mMult - price.readMult) * prefix * price.inputPerM) / 1_000_000;

/** Index of the first value above x in an ascending list. */
export function above(sorted: number[], x: number): number {
  let [lo, hi] = [0, sorted.length];
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const value = sorted[mid];
    if (value !== undefined && value <= x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function insertSorted(sorted: number[], value: number): void {
  sorted.splice(above(sorted, value), 0, value);
}

/** P that a gap ends within the next horizon (5 minutes unless given) given it has lasted t, from past gap durations in ascending order. */
export function returnProbability(sorted: number[], t: number, horizonMs: number = WINDOW_MS['5m']): number {
  const lasted = sorted.length - above(sorted, t);
  return lasted === 0 ? 0 : (above(sorted, t + horizonMs) - above(sorted, t)) / lasted;
}

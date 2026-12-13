// Pure: the numbers behind the How it works screen, from one request's prefix, price and window and a time away.
import { WINDOW_MS, staysWarm } from './keepWarm';
import { priceRequest, type Money, type Window } from './pricing';
import { prefixTokens, type MedianPrefix } from './replayCharts';

/** The most requests of a timeline that leave the server; the drawing shows the newest that fit its width. */
export const MAX_TIMELINE = 100;

export interface TimelineRequest {
  ts: number;
  window: Window;
}

/** The request at the median prefix, with the cache timeline it sits on. */
export interface HowItWorks extends MedianPrefix {
  window: Window;
  /** The timeline's requests in time order, ending at that request. */
  requests: TimelineRequest[];
}

const MIN_MS = 60_000;

/** The numbers the screen shows when the history has no priced request: 100,000 tokens on the 1-hour window at $5 per million, reads x0.1, writes x2. */
export const EXAMPLE: HowItWorks = {
  tokens: 100_000,
  model: 'example model',
  price: { inputPerM: 5, outputPerM: 25, write5mMult: 1.25, write1hMult: 2, readMult: 0.1, checked: 'example', verified: true },
  window: '1h',
  requests: [0, 3, 5, 6, 18, 24, 95, 99, 104].map((minute) => ({ ts: minute * MIN_MS, window: '1h' })),
};

/** The slider's far end: twice the window. */
export const maxAway = (window: Window): number => (2 * WINDOW_MS[window]) / MIN_MS;

/** The prefix as the next message finds it after this many minutes away: read while the window lasts, written after. */
export function prefixCost(how: HowItWorks, awayMinutes: number): Money {
  const field = staysWarm(awayMinutes * MIN_MS, how.window) ? 'read' : how.window === '5m' ? 'write5m' : 'write1h';
  return priceRequest(prefixTokens(field, how.tokens), how.window, how.price);
}

/** The share of the window still left after this many minutes away: 1 at once, 0 at the end and after. */
export const warmthAfter = (window: Window, awayMinutes: number): number => Math.max(0, 1 - (awayMinutes * MIN_MS) / WINDOW_MS[window]);

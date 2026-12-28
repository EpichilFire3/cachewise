// Pure: the numbers behind Home's warm-or-cold figures and the Guide's Advanced section, from one request's prefix, price and window and a time away.
import { MINUTE, staysWarm } from './keepWarm';
import { priceRequest, type Money, type Window } from './pricing';
import { prefixTokens, type MedianPrefix } from './replayCharts';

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

/** The numbers the screen shows when the history has no priced request: 100,000 tokens on the 1-hour window at $5 per million, reads x0.1, writes x2. */
export const EXAMPLE: HowItWorks = {
  tokens: 100_000,
  model: 'example model',
  price: { inputPerM: 5, outputPerM: 25, write5mMult: 1.25, write1hMult: 2, readMult: 0.1, checked: 'example', verified: true },
  window: '1h',
  requests: [0, 3, 5, 6, 18, 24, 95, 99, 104].map((minute) => ({ ts: minute * MINUTE, window: '1h' })),
};

/** The prefix as the next message finds it after this many minutes away: read while the window lasts, written after. */
export function prefixCost(how: HowItWorks, awayMinutes: number): Money {
  const field = staysWarm(awayMinutes * MINUTE, how.window) ? 'read' : how.window === '5m' ? 'write5m' : 'write1h';
  return priceRequest(prefixTokens(field, how.tokens), how.window, how.price);
}

/** What a cold start costs against a warm one for this model and window: the write multiplier over the read multiplier, to one decimal. */
export function coldTimes(how: HowItWorks): { write: number; read: number; times: number } {
  const { write5mMult, write1hMult, readMult } = how.price;
  const write = how.window === '5m' ? write5mMult : write1hMult;
  return { write, read: readMult, times: Math.round((write / readMult) * 10) / 10 };
}

/** The conversation a screen draws from: the median request of the loaded history, or the example when no request of it has a price. Home and the Guide both ask, so they cannot disagree. */
export function typicalOf({ found, replay }: { found: boolean; replay: { howItWorks: HowItWorks | null } }): { how: HowItWorks; isExample: boolean } {
  const own = found ? replay.howItWorks : null;
  return { how: own ?? EXAMPLE, isExample: own === null };
}

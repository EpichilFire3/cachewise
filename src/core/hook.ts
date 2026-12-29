// Pure: when the notify hook fires in an away gap, and what it would have done over the loaded history (spec Behaviour 1 to 10).
// The live timers and the replay both take their due time from dueTime, so the replay cannot drift from the hook.
import { MINUTE, WINDOW_MS } from './keepWarm';
import { inputTotal, wakeCostsOfRequest } from './live';
import { addMoney, NO_MONEY, priceOf, type Money, type PriceFile } from './pricing';
import { sessionRequests, type RequestView, type SessionView } from './sessions';

/** The hook's M is whole minutes before cold, one to 30; the server rejects anything else and the tab offers nothing else. */
export const MAX_MINUTES = 30;
export const DEFAULT_MINUTES = 10;
export const isMinutes = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= MAX_MINUTES;

/** The lead times the replay shows and Settings offers. */
export const REPLAY_MINUTES: readonly number[] = [1, 2, 5, 10, 15, 20, 30];
const DAY = 24 * 60 * MINUTE;

type Timed = Pick<RequestView, 'ts' | 'window'>;

/** When the hook fires: the first request's candidate that no later request of the gap reaches. `requests` run in time order from the opener. */
function dueFrom(requests: Timed[], minutes: number): { at: number; from: number } {
  let at = 0;
  let from = 0;
  for (const [i, r] of requests.entries()) {
    // On the 5-minute window the lead is 2.5 minutes: 10 minutes before its end would be before the agent stopped.
    at = r.ts + WINDOW_MS[r.window] - Math.min(minutes * MINUTE, WINDOW_MS[r.window] / 2);
    from = i;
    if ((requests[i + 1]?.ts ?? Infinity) > at) break;
  }
  return { at, from };
}

export const dueTime = (requests: Timed[], minutes: number): number => dueFrom(requests, minutes).at;

/** Each away gap's own requests in time order, the opener first, aligned with `session.awayGaps`. Subagent runs have caches of their own and are not in them. */
export function awayGapRequests(session: SessionView): RequestView[][] {
  const sorted = session.timelines.flatMap((t) => t.requests).sort((a, b) => a.ts - b.ts);
  let from = 0;
  // Gaps come in order and never overlap, so both ends only move forward.
  return session.awayGaps.map((g) => {
    while ((sorted[from]?.ts ?? Infinity) < g.start) from++;
    let to = from;
    while (to < sorted.length && (g.end === null || (sorted[to]?.ts ?? Infinity) < g.end)) to++;
    return sorted.slice(from, to);
  });
}

type Outcome = 'backInTime' | 'nearMiss' | 'laterReturn' | 'neverResumed';

/** The outcome of the notify that fires in a gap, or null when none fires (Behaviours 4 and 7). */
function outcomeOf(requests: RequestView[], end: number | null, minutes: number, now: number): Outcome | null {
  const { at, from } = dueFrom(requests, minutes);
  if (end !== null ? end <= at : at > now) return null;
  if (end === null) return 'neverResumed';
  // The cache's expiry at the fire: a wakeup before it ran out moves it later, one after it went cold does not undo it.
  const setter = requests[from];
  if (!setter) return null;
  let expiry = setter.ts + WINDOW_MS[setter.window];
  let window = WINDOW_MS[setter.window];
  for (const r of requests.slice(from + 1)) {
    if (r.ts > expiry) break;
    if (r.ts + WINDOW_MS[r.window] > expiry) [expiry, window] = [r.ts + WINDOW_MS[r.window], WINDOW_MS[r.window]];
  }
  if (end <= expiry) return 'backInTime';
  return end <= expiry + window ? 'nearMiss' : 'laterReturn';
}

/** What a set of gaps is worth: how many, the most they could have saved, and the tokens that is on. */
export interface Stake {
  count: number;
  /** Gaps whose last request has no price count here and in tokens, and are left out of the money. */
  money: Money;
  tokens: number;
  /** The tokens of the gaps that have a price, which `money` prices (Behaviour 5). */
  pricedTokens: number;
}

export interface HookRow {
  minutes: number;
  current: boolean;
  notifies: number;
  perDay: number;
  /** The most the hook could have saved: no log records why a person came back. */
  nearMisses: Stake;
  /** Near misses and later returns together. */
  ceiling: Stake;
  backInTime: number;
  neverResumed: number;
}

/** What the replay's figures were computed from, for their hovers (Behaviour 12 of the weekend spec). */
export interface HookInputs {
  /** The price-file entries of the models of the gaps' last requests: the rates and multipliers the money used. */
  prices: PriceFile;
  /** The divisor of a day figure: first to last request of the loaded history, at least one day. */
  days: number;
}

export interface HookReplay {
  /** Away gaps of the loaded history, busy ones included; 0 leaves nothing to replay. */
  gaps: number;
  /** Closed away gaps whose last request before the return has no price. */
  unpricedGaps: number;
  rows: HookRow[];
  /** What the money and the per-day figures were computed from, for their hovers; set on every replay, an empty one included. */
  inputs: HookInputs;
}

interface ReplayGap {
  requests: RequestView[];
  end: number | null;
  penalty: Money | null;
  tokens: number;
}

const EMPTY_STAKE: Stake = { count: 0, money: NO_MONEY, tokens: 0, pricedTokens: 0 };

function addStake(stake: Stake, gap: ReplayGap): Stake {
  return {
    count: stake.count + 1,
    money: gap.penalty ? addMoney(stake.money, gap.penalty) : stake.money,
    tokens: stake.tokens + gap.tokens,
    pricedTokens: gap.penalty ? stake.pricedTokens + gap.tokens : stake.pricedTokens,
  };
}

/** The hook replay: every away gap of the loaded history under M = 1, 2, 5, 10, 15, 20 and 30 and the current setting. `now` decides whether an open gap's due time has come. */
export function replayHook(sessions: SessionView[], current: number, now: number): HookReplay {
  const prices: PriceFile = {};
  const gaps = sessions.flatMap((s) =>
    awayGapRequests(s).flatMap((requests, i): ReplayGap[] => {
      const last = requests[requests.length - 1];
      const price = last && priceOf(s.prices, last.model);
      if (last && price) prices[last.model] = price;
      const end = s.awayGaps[i]?.end ?? null;
      return last ? [{ requests, end, penalty: wakeCostsOfRequest(last, s.prices)?.penalty ?? null, tokens: inputTotal(last.tokens) }] : [];
    }),
  );
  let [first, last] = [Infinity, -Infinity];
  for (const s of sessions) {
    for (const r of sessionRequests(s)) [first, last] = [Math.min(first, r.ts), Math.max(last, r.ts)];
  }
  const days = Math.max(1, (last - first) / DAY);
  const inputs: HookInputs = { prices, days };
  if (gaps.length === 0) return { gaps: 0, unpricedGaps: 0, rows: [], inputs };

  const rows = [...new Set([...REPLAY_MINUTES, current])]
    .sort((a, b) => a - b)
    .map((minutes): HookRow => {
      const row: HookRow = { minutes, current: minutes === current, notifies: 0, perDay: 0, nearMisses: EMPTY_STAKE, ceiling: EMPTY_STAKE, backInTime: 0, neverResumed: 0 };
      for (const gap of gaps) {
        const outcome = outcomeOf(gap.requests, gap.end, minutes, now);
        if (!outcome) continue;
        row.notifies++;
        if (outcome === 'backInTime') row.backInTime++;
        else if (outcome === 'neverResumed') row.neverResumed++;
        else {
          if (outcome === 'nearMiss') row.nearMisses = addStake(row.nearMisses, gap);
          row.ceiling = addStake(row.ceiling, gap);
        }
      }
      row.perDay = row.notifies / days;
      return row;
    });
  return { gaps: gaps.length, unpricedGaps: gaps.filter((g) => g.end !== null && !g.penalty).length, rows, inputs };
}

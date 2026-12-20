// Pure: the returns of the last 7 days and which of them found the cache gone cold. Coldness is read from the rewrite the one deciding function already worked out, never estimated from the length of a gap.
import { above, MINUTE } from './keepWarm';
import { addMoney, NO_MONEY, type Money } from './pricing';
import type { Rewrite } from './rewrites';
import { sessionRequests, type SessionView } from './sessions';

const WEEK_MS = 7 * 24 * 60 * MINUTE;

/** The cold return that cost the most, named by the session it happened in. */
export interface Costliest {
  sessionId: string;
  title: string | null;
  project: string;
  startTs: number | null;
  /** When the person came back: the human prompt. */
  at: number;
  /** How long they had been away. */
  awayMs: number;
  tokens: number;
  /** null: the model has no price. */
  extra: Money | null;
}

export interface Week {
  from: number;
  to: number;
  /** Sessions that made a request or had a return in the period. */
  sessions: number;
  returns: number;
  cold: number;
  /** The tokens read from scratch by every cold return, and by the priced ones alone, which `extra` prices. */
  tokens: number;
  pricedTokens: number;
  extra: Money;
  /** Cold returns whose model has no price. */
  unpriced: number;
  costliest: Costliest | null;
}

/** Priced beats unpriced; then the higher extra cost, or with none priced the more tokens; a tie goes to the later return. */
function isCostlier(a: Costliest, b: Costliest): boolean {
  if ((a.extra === null) !== (b.extra === null)) return a.extra !== null;
  const [x, y] = a.extra && b.extra ? [a.extra.point, b.extra.point] : [a.tokens, b.tokens];
  return x === y ? a.at > b.at : x > y;
}

/** Every closed gap of the session that ended in [from, to], each with the rewrite its first request made, when it made one. A return is the human prompt that ended an away gap; a fork's copied prompts are not in the log view. Home's week and the replay's breaks both read it, so a cold return is one thing. */
export function returnsOf(session: SessionView, from = -Infinity, to = Infinity): { at: number; awayMs: number; busy: boolean; rewrite: Rewrite | null }[] {
  const inPeriod = session.awayGaps.flatMap((gap, i) => (gap.end !== null && gap.end >= from && gap.end <= to ? [{ gap, end: gap.end, next: session.awayGaps[i + 1] }] : []));
  if (inPeriod.length === 0) return [];
  const own = session.timelines.flatMap((t) => t.requests).sort((a, b) => a.ts - b.ts || a.logIndex - b.logIndex);
  const times = own.map((r) => r.ts);
  // The next gap's opener is the last request of this turn, so it still counts as the first when the turn was one request long.
  return inPeriod.map(({ gap, end, next }) => {
    // Times are whole milliseconds, so the first one above end - 1 is the first at or after end.
    const first = own[above(times, end - 1)];
    return { at: end, awayMs: end - gap.start, busy: gap.busy, rewrite: first && first.ts <= (next?.start ?? Infinity) ? first.rewrite : null };
  });
}

/** The week before `now`, both ends included, over the sessions' own conversations: subagent runs have no returns. */
export function weekOf(sessions: SessionView[], now: number): Week {
  const [from, to] = [now - WEEK_MS, now];
  const week: Week = { from, to, sessions: 0, returns: 0, cold: 0, tokens: 0, pricedTokens: 0, extra: NO_MONEY, unpriced: 0, costliest: null };
  for (const session of sessions) {
    const returns = returnsOf(session, from, to);
    if (returns.length > 0 || sessionRequests(session).some((r) => r.ts >= from && r.ts <= to)) week.sessions++;
    week.returns += returns.length;
    for (const { at, awayMs, rewrite } of returns) {
      if (rewrite?.cause !== 'expiry') continue;
      week.cold++;
      week.tokens += rewrite.tokens;
      if (rewrite.extra) {
        week.pricedTokens += rewrite.tokens;
        week.extra = addMoney(week.extra, rewrite.extra);
      } else week.unpriced++;
      const own: Costliest = { sessionId: session.id, title: session.title, project: session.project, startTs: session.startTs, at, awayMs, tokens: rewrite.tokens, extra: rewrite.extra };
      if (!week.costliest || isCostlier(own, week.costliest)) week.costliest = own;
    }
  }
  return week;
}

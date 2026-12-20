// Pure: the breaks of the loaded history and which of them found the cache gone cold. Like week.ts, coldness is read from the rewrite the one deciding function already worked out, never estimated from the length of a gap.
import { WINDOW_MS } from './keepWarm';
import type { RequestView, SessionView } from './sessions';
import { sessionName } from './wording';

/** An away gap that has ended, with the request that came after it. */
export interface Break {
  durationMs: number;
  /** When the human prompt ended it. */
  end: number;
  busy: boolean;
  /** The session's next request is a rewrite caused by expiry. A break with no request after it is not one. */
  isColdReturn: boolean;
  /** The tokens that rewrite read again; 0 unless a cold return. */
  tokens: number;
  session: string;
}

/** Index of the first request at or after `ts` in a list ordered by time. */
function firstAtOrAfter(sorted: RequestView[], ts: number): number {
  let [lo, hi] = [0, sorted.length];
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((sorted[mid]?.ts ?? Infinity) < ts) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Every closed away gap of every session, busy ones included, each matched to the first request of the session's own conversation at or after its end. */
export function breaksOf(sessions: SessionView[]): Break[] {
  return sessions.flatMap((session) => {
    const own = session.timelines.flatMap((t) => t.requests).sort((a, b) => a.ts - b.ts || a.logIndex - b.logIndex);
    const name = sessionName(session);
    return session.awayGaps.flatMap((gap): Break[] => {
      if (gap.end === null) return [];
      const rewrite = own[firstAtOrAfter(own, gap.end)]?.rewrite;
      const isColdReturn = rewrite?.cause === 'expiry';
      return [{ durationMs: gap.end - gap.start, end: gap.end, busy: gap.busy, isColdReturn, tokens: isColdReturn ? rewrite.tokens : 0, session: name }];
    });
  });
}

export interface Outlast {
  /** Strictly longer than the window. */
  over5m: number;
  over1h: number;
  cold: number;
}

export function outlastCounts(breaks: Break[]): Outlast {
  const longer = (window: keyof typeof WINDOW_MS): number => breaks.filter((b) => b.durationMs > WINDOW_MS[window]).length;
  return { over5m: longer('5m'), over1h: longer('1h'), cold: breaks.filter((b) => b.isColdReturn).length };
}

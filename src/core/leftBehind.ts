// Pure: the caches of finished conversations, which nobody reads again and the provider holds for their whole window (spec Behaviour 62).
import { prefixOf, WINDOW_MS } from './keepWarm';
import { lastOf, windowEnd } from './live';
import type { RequestView, SessionView } from './sessions';

export interface LeftBehindRow {
  count: number;
  /** The cached conversation at each cache's last request. */
  tokens: number;
  /** Each cache's own window, added up. */
  heldMs: number;
}

export interface LeftBehind {
  /** Sessions whose last request's window is over. */
  ended: LeftBehindRow;
  /** The parts of a conversation a compaction ended. */
  summaries: LeftBehindRow;
  total: LeftBehindRow;
}

/** A request with nothing cached leaves nothing behind and is not counted. */
function rowOf(last: RequestView[]): LeftBehindRow {
  const cached = last.filter((r) => prefixOf(r.tokens) > 0);
  return {
    count: cached.length,
    tokens: cached.reduce((sum, r) => sum + prefixOf(r.tokens), 0),
    heldMs: cached.reduce((sum, r) => sum + WINDOW_MS[r.window], 0),
  };
}

/** The sessions' own conversations only: helper runs are not counted. */
export function leftBehindOf(sessions: SessionView[], now: number): LeftBehind {
  const ended: RequestView[] = [];
  const summaries: RequestView[] = [];
  for (const session of sessions) {
    const latest = lastOf(session.timelines);
    for (const t of session.timelines) {
      if (!t.isCompacted) continue;
      // The last in log order, which is the one the compaction followed.
      const last = t.requests.find((r) => r.logIndex === t.requests.length - 1);
      if (last) summaries.push(last);
    }
    // A last request a compaction already ended is that summary's cache, counted once.
    const isSummarised = latest && session.timelines.some((t) => t.isCompacted && t.requests.includes(latest));
    if (latest && !isSummarised && now > windowEnd(latest)) ended.push(latest);
  }
  return { ended: rowOf(ended), summaries: rowOf(summaries), total: rowOf([...ended, ...summaries]) };
}

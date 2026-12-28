// Pure: the caches of finished conversations, which nobody reads again and the provider holds for their whole window (spec Behaviour 62).
import { prefixOf, WINDOW_MS } from './keepWarm';
import { windowEnd } from './live';
import type { RequestView, SessionView, TimelineView } from './sessions';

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

/** The last in log order, the order of record (spec Failure 44): a timestamp can run backwards. */
const lastLogged = (t: TimelineView): RequestView | undefined => t.requests.find((r) => r.logIndex === t.requests.length - 1);

/** The sessions' own conversations only: helper runs are not counted. */
export function leftBehindOf(sessions: SessionView[], now: number): LeftBehind {
  const ended: RequestView[] = [];
  const summaries: RequestView[] = [];
  for (const session of sessions) {
    for (const t of session.timelines) {
      const last = t.isCompacted && lastLogged(t);
      if (last) summaries.push(last);
    }
    const final = session.timelines.at(-1);
    // A last request a compaction already ended is that summary's cache, counted once.
    const latest = final && !final.isCompacted ? lastLogged(final) : undefined;
    if (latest && now > windowEnd(latest)) ended.push(latest);
  }
  return { ended: rowOf(ended), summaries: rowOf(summaries), total: rowOf([...ended, ...summaries]) };
}

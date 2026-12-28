// Pure: the caches of finished conversations, which nobody reads again and the provider holds for their whole window (spec Behaviour 62).
import { prefixOf, WINDOW_MS } from './keepWarm';
import { windowEnd } from './live';
import type { RequestView, SessionView, TimelineView } from './sessions';

export interface LeftBehindRow {
  count: number;
  /** The cached conversation at each cache's last request. */
  tokens: number;
  /** Each cache's own window, added up; a last request with nothing cached adds none. */
  heldMs: number;
}

export interface LeftBehind {
  /** Sessions whose last request's window is over. */
  ended: LeftBehindRow;
  /** The parts of a conversation a compaction ended and a later request of the session followed. */
  summaries: LeftBehindRow;
  total: LeftBehindRow;
}

/**
 * An ended session with nothing cached still counts (a compacted part with nothing cached never gets here), but held
 * nothing: its window may only be the parser's fallback.
 */
function rowOf(last: RequestView[]): LeftBehindRow {
  return {
    count: last.length,
    tokens: last.reduce((sum, r) => sum + prefixOf(r.tokens), 0),
    heldMs: last.reduce((sum, r) => sum + (prefixOf(r.tokens) > 0 ? WINDOW_MS[r.window] : 0), 0),
  };
}

/** The last in log order, the order of record: a timestamp can run backwards. */
const lastLogged = (t: TimelineView): RequestView | undefined => t.requests.find((r) => r.logIndex === t.requests.length - 1);

/** The sessions' own conversations only: helper runs are not counted. */
export function leftBehindOf(sessions: SessionView[], now: number): LeftBehind {
  const ended: RequestView[] = [];
  const summaries: RequestView[] = [];
  for (const session of sessions) {
    // A part with a later one was ended by a compaction, and only such a part is a summary's: a compaction with no
    // request after it leaves the session's own last cache, counted once, under the ended sessions.
    for (const t of session.timelines.slice(0, -1)) {
      const last = lastLogged(t);
      if (last && prefixOf(last.tokens) > 0) summaries.push(last);
    }
    const final = session.timelines.at(-1);
    const latest = final && lastLogged(final);
    if (latest && now > windowEnd(latest)) ended.push(latest);
  }
  return { ended: rowOf(ended), summaries: rowOf(summaries), total: rowOf([...ended, ...summaries]) };
}

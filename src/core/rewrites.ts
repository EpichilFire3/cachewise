// Pure: works out whether a request rewrote a prefix the cache already held, and why, and totals those rewrites. The one place a request's cause is worked out.
import { totalCompactionCalls, type CompactionCall, type CompactionCallTotals } from './compactionCalls';
import { prefixOf, WINDOW_MS } from './keepWarm';
import { addMoney, NO_MONEY, type Money, type ModelPrice, type Window } from './pricing';
import type { DecidingMissReason, PrefixPart } from './requestRecords';
import { priceWriteOverRead } from './replayCharts';
import type { RunView, SessionView } from './sessions';
import type { RawRequest } from './transcript';

export type RewriteCause = 'compaction' | 'expiry' | 'model switch' | 'early prefix change' | 'unknown';
/** A change that applied besides the cause. */
export type AlsoChanged = 'expiry' | 'model switch' | PrefixPart;

export interface Rewrite {
  /** What the request before it had cached that this one did not read, at most what this one wrote. */
  tokens: number;
  cause: RewriteCause;
  /** The parts an early prefix change names; empty for every other cause. */
  changed: PrefixPart[];
  /** true: Claude Code recorded the cause; false: it was worked out. */
  isRecorded: boolean;
  also: AlsoChanged[];
  /** An unknown cause: a change could not be seen because a request record is missing. Otherwise the records showed no change. */
  isDetailMissing: boolean;
  /** Rewritten tokens at the write price of the window written on, less the read price; null: the model has no price-file entry. */
  extra: Money | null;
}

// Claude Code's own miss counter counts a miss over 5% of the prefix and at least 2,000 tokens, so the two counts compare.
const MIN_SHARE = 0.05;
const MIN_TOKENS = 2000;

const RECORDED: Record<DecidingMissReason, { cause: RewriteCause; part?: PrefixPart }> = {
  model_changed: { cause: 'model switch' },
  system_changed: { cause: 'early prefix change', part: 'system prompt' },
  tools_changed: { cause: 'early prefix change', part: 'tools' },
  messages_changed: { cause: 'early prefix change', part: 'earlier messages' },
};

/**
 * The rewrite `cur` made of the prefix `prev` had cached, or null when it is none. `prev` is the request before it
 * in the log, across a compaction; `prevWindow` the window it wrote on, `window` the one `cur` wrote on.
 */
export function rewriteOf(prev: RawRequest, cur: RawRequest, prevWindow: Window, window: Window, price: ModelPrice | undefined): Rewrite | null {
  const cached = prefixOf(prev);
  const tokens = Math.max(0, Math.min(cached - cur.read, cur.write5m + cur.write1h + cur.writeUnsplit));
  if (tokens < MIN_TOKENS || tokens <= cached * MIN_SHARE) return null;

  // The start of a request is the record's time; a reply is logged when it finishes writing, so it runs late.
  const [from, to] = prev.startTs !== undefined && cur.startTs !== undefined ? [prev.startTs, cur.startTs] : [prev.ts, cur.ts];
  const isExpired = to - from > WINDOW_MS[prevWindow];
  const isModelChanged = cur.model !== prev.model;
  const seen = cur.changed ?? [];
  const recorded = cur.missReason && cur.missReason !== 'other' ? RECORDED[cur.missReason] : undefined;

  let cause: RewriteCause = 'unknown';
  let changed: PrefixPart[] = [];
  let isRecorded = false;
  if (prev.segment !== cur.segment) cause = 'compaction';
  else if (isExpired) cause = 'expiry';
  else if (recorded) {
    cause = recorded.cause;
    changed = recorded.part ? [recorded.part] : [];
    isRecorded = true;
  } else if (isModelChanged) cause = 'model switch';
  else if (seen.length > 0) {
    cause = 'early prefix change';
    changed = seen;
  }

  const also: AlsoChanged[] = [];
  if (cause === 'compaction' && isExpired) also.push('expiry');
  if (cause !== 'model switch' && isModelChanged) also.push('model switch');
  // After a compaction the messages differ by definition, which says nothing.
  also.push(...seen.filter((part) => !changed.includes(part) && !(cause === 'compaction' && part === 'earlier messages')));

  return {
    tokens,
    cause,
    changed,
    isRecorded,
    also,
    isDetailMissing: !cur.changed || prev.startTs === undefined,
    extra: price ? priceWriteOverRead(tokens, window, price).extra : null,
  };
}

const REWRITE_CAUSES: RewriteCause[] = ['compaction', 'expiry', 'model switch', 'early prefix change', 'unknown'];

export interface CauseTotal {
  cause: RewriteCause;
  count: number;
  tokens: number;
  /** The tokens of the priced rewrites alone: what `extra` prices. */
  pricedTokens: number;
  /** The extra cost of the priced rewrites; the unpriced ones add nothing. */
  extra: Money;
}

export interface RewriteTotals {
  /** One row for each cause, in REWRITE_CAUSES order, zeros included. */
  causes: CauseTotal[];
  /** Rewrites whose model has no price-file entry: counted, with no extra cost. */
  unpriced: number;
  /** The estimated calls of the compactions, kept apart: never part of a row above. */
  compactionCalls: CompactionCallTotals;
  /** The earliest and the latest request of the loaded logs; null when there is none. */
  period: { from: number; to: number } | null;
}

/** The rewrites of the given requests (every session's and subagent run's, on the Sessions screen), summed per cause from the same per-request rewrites the session page lists, and the compaction calls, counted apart. */
export function totalRewrites(requests: { ts: number; rewrite: Rewrite | null }[], calls: CompactionCall[]): RewriteTotals {
  const rewrites = requests.flatMap((r) => (r.rewrite ? [r.rewrite] : []));
  const times = requests.map((r) => r.ts);
  return {
    causes: REWRITE_CAUSES.map((cause) => {
      const own = rewrites.filter((r) => r.cause === cause);
      return {
        cause,
        count: own.length,
        tokens: own.reduce((sum, r) => sum + r.tokens, 0),
        pricedTokens: own.reduce((sum, r) => (r.extra ? sum + r.tokens : sum), 0),
        extra: own.reduce((sum, r) => (r.extra ? addMoney(sum, r.extra) : sum), NO_MONEY),
      };
    }),
    unpriced: rewrites.filter((r) => !r.extra).length,
    compactionCalls: totalCompactionCalls(calls),
    period: times.length > 0 ? { from: times.reduce((a, b) => Math.min(a, b)), to: times.reduce((a, b) => Math.max(a, b)) } : null,
  };
}

/** Rewrites from this many tokens, for these causes, send a rewrite alert; an expiry is the person's own time away and a compaction cannot be avoided. */
const ALERT_MIN_TOKENS = 20_000;
const ALERT_CAUSES: RewriteCause[] = ['model switch', 'early prefix change', 'unknown'];

export interface AlertRewrite {
  /** Names the request across reads: its place in its conversation's log, which a later request never moves. */
  key: string;
  session: SessionView;
  /** null: the request is the session's own. */
  run: RunView | null;
  rewrite: Rewrite;
}

/** The rewrites of the sessions and their subagent runs that would send a rewrite alert. */
export function findAlertRewrites(sessions: SessionView[]): AlertRewrite[] {
  return sessions.flatMap((session) =>
    [{ run: null, timelines: session.timelines }, ...session.subagents.map((run) => ({ run, timelines: run.timelines }))].flatMap(({ run, timelines }) =>
      timelines.flatMap((t) =>
        t.requests.flatMap(({ logIndex, rewrite }) =>
          rewrite && rewrite.tokens >= ALERT_MIN_TOKENS && ALERT_CAUSES.includes(rewrite.cause)
            ? [{ key: `${session.id}/${run?.id ?? ''}/${t.segment}/${logIndex}`, session, run, rewrite }]
            : [],
        ),
      ),
    ),
  );
}

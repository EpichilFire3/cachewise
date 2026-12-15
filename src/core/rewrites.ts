// Pure: works out whether a request rewrote a prefix the cache already held, and why. The session view and the
// totals both read it, so the two cannot disagree on a cause.
import { prefixOf, WINDOW_MS } from './keepWarm';
import { priceRequest, type Money, type ModelPrice, type Window } from './pricing';
import type { DecidingMissReason, PrefixPart } from './requestRecords';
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
  lacksDetail: boolean;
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

function extraCost(tokens: number, window: Window, price: ModelPrice): Money {
  const none = { input: 0, read: 0, write5m: 0, write1h: 0, writeUnsplit: 0, output: 0 };
  const written = priceRequest({ ...none, [window === '5m' ? 'write5m' : 'write1h']: tokens }, window, price);
  const read = priceRequest({ ...none, read: tokens }, window, price);
  return { point: written.point - read.point, low: written.low - read.low, high: written.high - read.high };
}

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
  if (cause !== 'compaction') also.push(...seen.filter((part) => !changed.includes(part)));

  return {
    tokens,
    cause,
    changed,
    isRecorded,
    also,
    lacksDetail: !cur.changed || prev.startTs === undefined,
    extra: price ? extraCost(tokens, window, price) : null,
  };
}

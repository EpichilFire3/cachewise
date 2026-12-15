// Pure: estimates what the call Claude Code made to summarise a conversation cost. The log holds the call's sizes and not its usage, so the estimate is never added to a measured cost.
import { prefixOf, staysWarm } from './keepWarm';
import { addMoney, NO_MONEY, priceRequest, type Money, type ModelPrice, type Window } from './pricing';
import type { CompactionRecord, RawRequest } from './transcript';

export interface CompactionCall {
  trigger: 'manual' | 'auto';
  /** The call started inside the window of the last request before the compaction. */
  isWarm: boolean;
  /** The summarised context. */
  contextTokens: number;
  /** The part of it priced at the cache read price: what the last request had cached, when warm; otherwise 0. */
  cachedTokens: number;
  summaryTokens: number;
  /** The model of the last request before the compaction. */
  model: string;
  /** null: the model has no price-file entry. */
  cost: Money | null;
}

/**
 * The call behind a compaction, or null when the log recorded no numbers for it. `last` is the request before the
 * compaction, `window` the one it wrote on. The call started when its duration had run out before the compaction.
 */
export function compactionCallOf(record: CompactionRecord, last: RawRequest, window: Window, price: ModelPrice | undefined): CompactionCall | null {
  const { numbers } = record;
  if (!numbers) return null;
  // The window runs from the start of a request, as the expiry rule counts it; the log time of a reply is its end.
  const isWarm = staysWarm(record.ts - numbers.durationMs - (last.startTs ?? last.ts), window);
  const cachedTokens = isWarm ? Math.min(prefixOf(last), numbers.contextTokens) : 0;
  const tokens = { input: numbers.contextTokens - cachedTokens, read: cachedTokens, write5m: 0, write1h: 0, writeUnsplit: 0, output: numbers.summaryTokens };
  return {
    trigger: numbers.trigger,
    isWarm,
    contextTokens: numbers.contextTokens,
    cachedTokens,
    summaryTokens: numbers.summaryTokens,
    model: last.model,
    cost: price ? priceRequest(tokens, window, price) : null,
  };
}

export interface CompactionCallTotals {
  count: number;
  cold: number;
  /** Started by Claude Code and not by the person. */
  auto: number;
  contextTokens: number;
  /** The estimated cost of the priced calls; the unpriced ones add nothing. */
  cost: Money;
  unpriced: number;
}

export function totalCompactionCalls(calls: CompactionCall[]): CompactionCallTotals {
  return {
    count: calls.length,
    cold: calls.filter((c) => !c.isWarm).length,
    auto: calls.filter((c) => c.trigger === 'auto').length,
    contextTokens: calls.reduce((sum, c) => sum + c.contextTokens, 0),
    cost: calls.reduce((sum, c) => (c.cost ? addMoney(sum, c.cost) : sum), NO_MONEY),
    unpriced: calls.filter((c) => !c.cost).length,
  };
}

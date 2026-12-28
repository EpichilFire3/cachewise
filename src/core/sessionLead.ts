// Pure: the figures a session's page leads with, from the marks of its own conversation.
import { addMoney, NO_MONEY, type Money } from './pricing';
import type { StripMark } from './turnStrip';

export interface SessionLead {
  /** Requests that re-read the conversation, whatever the cause; a first request is none. */
  count: number;
  tokens: number;
  /** What the priced re-reads cost over a warm reply; null: there are re-reads and none has a price. */
  extra: Money | null;
  /** The break followed by the dearest re-read, by tokens when one of them has no price; null: no break was followed by one. */
  costliest: StripMark | null;
}

const tokensOf = ({ request }: StripMark): number => request.rewrite?.tokens ?? 0;

export function sessionLead(marks: StripMark[]): SessionLead {
  const reReads = marks.filter((m) => m.request.rewrite);
  const prices = reReads.flatMap((m) => m.request.rewrite?.extra ?? []);
  const afterBreak = reReads.filter((m) => m.breakGap);
  // An unpriced re-read has no cost to compare, so then every one is compared by its tokens.
  const isPriced = afterBreak.every((m) => m.request.rewrite?.extra);
  const sizeOf = (m: StripMark): number => (isPriced ? (m.request.rewrite?.extra?.point ?? 0) : tokensOf(m));
  return {
    count: reReads.length,
    tokens: reReads.reduce((sum, m) => sum + tokensOf(m), 0),
    extra: reReads.length > 0 && prices.length === 0 ? null : prices.reduce(addMoney, NO_MONEY),
    costliest: afterBreak.length > 0 ? afterBreak.reduce((best, m) => (sizeOf(m) > sizeOf(best) ? m : best)) : null,
  };
}

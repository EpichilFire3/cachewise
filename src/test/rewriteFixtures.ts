import type { RewriteTotals } from '../core/rewrites';

const ZERO = { point: 0, low: 0, high: 0 };

/** The rewrite totals of a session list with no rewrite: one zero row per cause, nothing unpriced, no period. */
export const NO_REWRITES: RewriteTotals = {
  causes: [
    { cause: 'compaction', count: 0, tokens: 0, extra: ZERO },
    { cause: 'expiry', count: 0, tokens: 0, extra: ZERO },
    { cause: 'model switch', count: 0, tokens: 0, extra: ZERO },
    { cause: 'early prefix change', count: 0, tokens: 0, extra: ZERO },
    { cause: 'unknown', count: 0, tokens: 0, extra: ZERO },
  ],
  unpriced: 0,
  period: null,
};

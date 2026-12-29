import { describe, expect, it } from 'vitest';
import type { RewriteCause } from '../core/rewrites';
import { causeAdvice } from '../core/wording';

// Spec ui-declutter-and-cache-actions Addendum 1, Failure 19: "An advice text that names the warning switch uses its
// label, "Warn me before the cache goes cold"." The switch itself is in settingsSections.test.ts.

const CAUSES: RewriteCause[] = ['compaction', 'expiry', 'model switch', 'early prefix change', 'unknown'];

describe('advice that names the warning switch', () => {
  it('uses its label', () => {
    const naming = CAUSES.map(causeAdvice).filter((advice) => /\bwarn/i.test(advice));

    expect({ found: naming.length > 0, others: naming.filter((advice) => !advice.includes('Warn me before the cache goes cold')) }).toEqual({ found: true, others: [] });
  });
});

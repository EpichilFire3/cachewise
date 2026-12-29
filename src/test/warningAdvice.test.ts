import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RewriteCause } from '../core/rewrites';
import { causeAdvice } from '../core/wording';
import { restoreStorage } from './displayModeRig';
import { textIn } from './screens';
import { openSetup, type SetupPage, stepsOf } from './setupRig';

// Spec ui-declutter-and-cache-actions Addendum 1, Failure 19: "An advice text that names the warning switch uses its
// label, "Warn me before the cache goes cold"." Setup's step two names the switch; a cause's advice need not, and one
// that does uses the label too. The switch itself is in settingsSections.test.ts.

const LABEL = 'Warn me before the cache goes cold';
const CAUSES: RewriteCause[] = ['compaction', 'expiry', 'model switch', 'early prefix change', 'unknown'];

const open: SetupPage[] = [];

afterEach(async () => {
  for (const { page } of open.splice(0)) await page.unmount();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('advice that names the warning switch', () => {
  it('uses its label', async () => {
    const opened = await openSetup();
    open.push(opened);
    const naming = CAUSES.map(causeAdvice).filter((advice) => /\bwarn/i.test(advice));

    expect({ inStepTwo: textIn(stepsOf(opened).two).includes(LABEL), others: naming.filter((advice) => !advice.includes(LABEL)) }).toEqual({ inStepTwo: true, others: [] });
  });
});

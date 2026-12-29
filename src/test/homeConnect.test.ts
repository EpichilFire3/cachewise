import { afterEach, describe, expect, it, vi } from 'vitest';
import { restoreStorage } from './displayModeRig';
import { DEFINITION } from './homeRig';
import { openSetup, type SetupPage } from './setupRig';
import { said } from './statementText';

// Spec ui-declutter-and-cache-actions Addendum 1, Behaviour 86: until the live state has loaded, and after it has failed
// to load, Home draws neither the button to Setup nor what replaces it. Whether this is the demo is part of the live
// state, so the two cases are the demo's too. What Home ends with once it has loaded is in setupSection.test.ts.

const open: SetupPage[] = [];

afterEach(async () => {
  for (const { page } of open.splice(0)) await page.unmount();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('what Home ends with while the live state is not there', () => {
  const states: { state: string; live: 'waits' | 'fails' }[] = [
    { state: 'has not loaded', live: 'waits' },
    { state: 'has failed to load', live: 'fails' },
  ];

  it.each(states)('is neither the button nor a replacement when the live state $state', async ({ live }) => {
    const opened = await openSetup({ screen: 'home', live });
    open.push(opened);

    const text = said(opened.page.markup());
    expect({
      drawn: text.includes(DEFINITION),
      button: text.includes('connect your sessions'),
      chip: /\bconnected\b/.test(text),
      sample: text.includes('this is sample data'),
    }).toEqual({ drawn: true, button: false, chip: false, sample: false });
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseRoute, type Route } from '../ui/lib/route';
import { norm } from './detailsRig';
import { restoreStorage } from './displayModeRig';
import { FakeElement } from './fakePage';
import { headings, HOME_TITLE, WARM_OR_COLD } from './homeRig';
import { openSetup, type SetupPage } from './setupRig';

// Spec ui-declutter-and-cache-actions Behaviour 26: the address that named the Guide's how-it-works section lands on
// Home's "Warm or cold" panel, with the focus on it. The Shell is mounted on the fake page over a stand-in server
// (setupRig.ts). What the address reads as is in guideRoute.test.ts.

const open: SetupPage[] = [];

async function shellAt(route: Route): Promise<SetupPage> {
  const opened = await openSetup({ screen: route });
  open.push(opened);
  return opened;
}

afterEach(async () => {
  for (const { page } of open.splice(0)) await page.unmount();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const FORMER = '#/guide/how';

/** Whether Home is shown, and what has the focus; a browser gives a title the focus only when it has a tabindex. */
function landing({ page }: SetupPage): { home: boolean; focus: string; focusable: boolean } {
  const at = page.root.ownerDocument?.activeElement;
  const element = at instanceof FakeElement && page.root.contains(at) ? at : null;
  return {
    home: headings(page.markup()).some((h) => h.level === 'h1' && h.text === HOME_TITLE),
    focus: norm(element?.textContent ?? ''),
    focusable: element?.hasAttribute('tabindex') ?? false,
  };
}

const ON_WARM_OR_COLD = { home: true, focus: WARM_OR_COLD, focusable: true };

describe('the former address of How it works', () => {
  it('puts the focus on Warm or cold when the page opens at it', async () => {
    expect(landing(await shellAt(parseRoute(FORMER)))).toEqual(ON_WARM_OR_COLD);
  });

  const starts: { from: string; route: Route }[] = [
    { from: 'the Guide', route: { name: 'guide' } },
    { from: 'the top of Home', route: { name: 'home' } },
  ];

  it.each(starts)('moves the focus to Warm or cold from $from', async ({ route }) => {
    const opened = await shellAt(route);

    await opened.go(parseRoute(FORMER));

    expect(landing(opened)).toEqual(ON_WARM_OR_COLD);
  });
});

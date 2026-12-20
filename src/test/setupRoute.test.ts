import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseRoute, routeFragment, routeTitle, type Route } from '../ui/lib/route';
import { Shell } from '../ui/Shell';
import { norm } from './detailsRig';
import { restoreStorage } from './displayModeRig';
import { FakeElement } from './fakePage';
import { SETUP } from './homeRig';
import { renderSeeded } from './screens';
import { openSetup, type SetupPage } from './setupRig';
import { NOW } from './shellFixtures';
import { attrOf } from './theme';

// Spec e3-landing-and-setup Behaviour 3: `#/setup` opens Home with the focus on the Setup heading, the rail marking
// Home and the title Home's. That `#/setup/anything` names no page is in homeRoute.test.ts.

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

/** The element with the focus: whether it is a heading, and its text. */
function focused({ page }: SetupPage): { heading: boolean; text: string } {
  const at = page.root.ownerDocument?.activeElement;
  if (!(at instanceof FakeElement) || at.nodeName === 'BODY') return { heading: false, text: '' };
  return { heading: /^H[1-6]$/.test(at.nodeName), text: norm(at.textContent) };
}

describe('the setup address', () => {
  it('reads #/setup as the setup route', () => {
    expect(parseRoute('#/setup')).toEqual({ name: 'setup' });
  });

  it('writes the setup page as #/setup', () => {
    expect(routeFragment({ name: 'setup' })).toBe('#/setup');
  });

  it('titles the setup route Home - cachewise', () => {
    expect(routeTitle({ name: 'setup' })).toBe('Home - cachewise');
  });

  it('marks only #/ as current at the setup address', () => {
    const markup = renderSeeded([], createElement(Shell, { route: { name: 'setup' } }), NOW);
    const current = [...markup.matchAll(/<a\b[^>]*>/g)].map((m) => m[0]).filter((tag) => attrOf(tag, 'aria-current') === 'page');

    expect(current.map((tag) => attrOf(tag, 'href'))).toEqual(['#/']);
  });

  it('opens with the focus on the Setup heading', async () => {
    expect(focused(await shellAt({ name: 'setup' }))).toEqual({ heading: true, text: SETUP });
  });

  // The link that ends the opening is pressed with Home already drawn.
  it('moves the focus to the Setup heading when the address changes from Home', async () => {
    const opened = await shellAt({ name: 'home' });

    await opened.go({ name: 'setup' });

    expect(focused(opened)).toEqual({ heading: true, text: SETUP });
  });

  it('leaves the focus off the Setup heading at #/', async () => {
    expect(focused(await shellAt({ name: 'home' })).text).not.toBe(SETUP);
  });
});

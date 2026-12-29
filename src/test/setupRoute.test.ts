import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseRoute, routeFragment, routeTitle, type Route } from '../ui/lib/route';
import { Shell } from '../ui/Shell';
import { restoreStorage } from './displayModeRig';
import { headings, LAST_WEEK } from './homeRig';
import { renderSeeded } from './screens';
import { openSetup, type SetupPage } from './setupRig';
import { NOW } from './shellFixtures';
import { attrOf } from './theme';

// Spec ui-declutter-and-cache-actions Behaviour 33: `#/setup` is a screen of its own, titled "Connect Claude Code",
// outside the rail, which marks nothing (ticket #94). That `#/setup/anything` names no page is in homeRoute.test.ts.

const open: SetupPage[] = [];

async function shellAt(route: Route): Promise<SetupPage> {
  const opened = await openSetup({ screen: route });
  open.push(opened);
  return opened;
}

const TITLE = 'connect claude code';

/** Whether the page shows Setup's title, and whether it shows Home, told by the heading of its week. */
function titles({ page }: SetupPage): { setup: boolean; home: boolean } {
  const texts = headings(page.markup()).map((h) => h.text);
  return { setup: texts.includes(TITLE), home: texts.includes(LAST_WEEK) };
}

afterEach(async () => {
  for (const { page } of open.splice(0)) await page.unmount();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('the setup address', () => {
  it('reads #/setup as the setup route', () => {
    expect(parseRoute('#/setup')).toEqual({ name: 'setup' });
  });

  it('writes the setup page as #/setup', () => {
    expect(routeFragment({ name: 'setup' })).toBe('#/setup');
  });

  it('titles the setup route Connect Claude Code - cachewise', () => {
    expect(routeTitle({ name: 'setup' })).toBe('Connect Claude Code - cachewise');
  });

  // Ticket #94, spec L1 Behaviour 21: "The rail highlights the item whose screen is shown: ...; nothing for Setup."
  it('marks no rail item as current at the setup address', () => {
    const markup = renderSeeded([], createElement(Shell, { route: { name: 'setup' } }), NOW);
    const links = [...markup.matchAll(/<a\b[^>]*>/g)].map((m) => m[0]);

    expect({ rail: links.some((tag) => attrOf(tag, 'href') === '#/'), current: links.filter((tag) => attrOf(tag, 'aria-current') !== undefined) }).toEqual({ rail: true, current: [] });
  });

  it('opens the screen titled Connect Claude Code, not Home', async () => {
    expect(titles(await shellAt({ name: 'setup' }))).toEqual({ setup: true, home: false });
  });

  // The link that ends the opening is pressed with Home already drawn.
  it('replaces Home with Setup when the address changes from Home', async () => {
    const opened = await shellAt({ name: 'home' });
    const before = titles(opened);

    await opened.go({ name: 'setup' });

    expect({ before, after: titles(opened) }).toEqual({ before: { setup: false, home: true }, after: { setup: true, home: false } });
  });
});

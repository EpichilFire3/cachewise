import { createElement, type ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LiveCard } from '../ui/components/LiveCard';
import { Replay } from '../ui/screens/Replay';
import { SessionDetail } from '../ui/screens/SessionDetail';
import { Sessions } from '../ui/screens/Sessions';
import { Settings } from '../ui/screens/Settings';
import { mount, type Page } from './detailsRig';
import { removeTempDirs } from './jsonl';
import { SESSION_ID } from './liveFixtures';
import { NOW, WAITING } from './shellFixtures';
import { screenData } from './shellScreens';

// Ticket #25, criterion 5, repaired for ticket #49 Behaviour 16: "No "Show details" button exists." The
// Show details control of ticket #25 is gone from every screen, so there is nothing to press. The tree is
// mounted on a fake page (detailsRig.ts), as a browser draws it, and no button on it says show details.

const pages: Page[] = [];

async function open(tree: ReactElement, data?: Parameters<typeof mount>[2]): Promise<Page> {
  const page = await mount(tree, NOW, data);
  pages.push(page);
  return page;
}

afterEach(async () => {
  // Each page unmounts and settles before the globals it stubbed are removed.
  for (const page of pages.splice(0)) await page.unmount();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

const SCREENS: { name: string; screen: () => ReactElement }[] = [
  { name: 'Sessions', screen: () => createElement(Sessions, { onOpen: () => undefined }) },
  { name: 'Session detail', screen: () => createElement(SessionDetail, { id: SESSION_ID }) },
  { name: 'Replay', screen: () => createElement(Replay) },
  { name: 'Settings', screen: () => createElement(Settings) },
];

describe('no Show details button', () => {
  it('is drawn on a live card', async () => {
    const page = await open(createElement(LiveCard, { card: WAITING }));

    expect({ drawn: page.text().length > 0, buttons: page.places('show details') }).toEqual({ drawn: true, buttons: [] });
  });

  it.each(SCREENS)('is drawn on $name', async ({ screen }) => {
    const page = await open(screen(), await screenData());

    expect({ drawn: page.text().length > 0, buttons: page.places('show details') }).toEqual({ drawn: true, buttons: [] });
  });
});

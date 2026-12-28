import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseRoute } from '../ui/lib/route';
import { Shell } from '../ui/Shell';
import { visit } from './clientRig';
import { cardsIn, COLD, NOW, responseOf } from './continueFixtures';
import { norm, settle } from './detailsRig';
import { type ModePage, restoreStorage } from './displayModeRig';
import { clickOn, elementsIn } from './fakePage';
import { renderSeeded, textIn } from './screens';
import { liveResponse } from './shellFixtures';
import { attrOf } from './theme';
import { sessionsResponse } from './themeScreens';

// The tabs of Continue: spec L1 Behaviour 45 ('The Continue screen has two tabs, "Pick up" and "All sessions"; each tab
// has its own address'). The All sessions address is in continueRoute.test.ts.

const pages: ModePage[] = [];

afterEach(async () => {
  for (const page of pages.splice(0)) await page.unmount();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('the Continue address', () => {
  it('shows the Continue screen with the Pick up tab selected', () => {
    const markup = renderSeeded(
      [
        [['live'], liveResponse([])],
        [['sessions'], sessionsResponse()],
        [['continue'], responseOf([COLD])],
      ],
      createElement(Shell, { route: parseRoute('#/continue') }),
      NOW,
    );

    const tabs = [...markup.matchAll(/<(\w+)\b[^>]*\srole="tab"[^>]*>([\s\S]*?)<\/\1>/g)].map((m) => ({ name: textIn(m[2] ?? ''), selected: attrOf(m[0], 'aria-selected') }));
    expect({ tabs, cards: cardsIn(markup).length }).toEqual({
      tabs: [
        { name: 'Pick up', selected: 'true' },
        { name: 'All sessions', selected: 'false' },
      ],
      cards: 1,
    });
  });
});

/** An address bar at #/continue: what the page writes to it, by the hash, by assign and replace, or through the history. */
function stubAddress(): { hash: string } {
  const address = { hash: '#/continue', pathname: '/', search: '', origin: 'http://127.0.0.1:4179' };
  const go = (url: string | URL | null | undefined): void => {
    const at = String(url ?? '').indexOf('#');
    if (at >= 0) address.hash = String(url).slice(at);
  };
  const move = (_state: unknown, _title: string, url?: string | URL | null): void => go(url);
  vi.stubGlobal('location', Object.assign(address, { assign: go, replace: go }));
  vi.stubGlobal('history', { state: null, length: 1, pushState: move, replaceState: move });
  return address;
}

describe('a press of the All sessions tab', () => {
  it('goes to the All sessions address', async () => {
    const page = await visit(responseOf([COLD]));
    pages.push(page);
    const address = stubAddress();
    const tab = elementsIn(page.root).find((e) => e.getAttribute('role') === 'tab' && norm(e.textContent) === 'all sessions');
    if (tab === undefined) throw new Error('the screen has no tab named All sessions');

    clickOn(tab);
    await settle();

    // A tab that is a link goes to its href by the browser's own default, which the fake page lacks.
    expect(parseRoute(tab.getAttribute('href') ?? address.hash)).toEqual({ name: 'sessions' });
  });
});

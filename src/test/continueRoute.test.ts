import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseRoute, type Route } from '../ui/lib/route';
import { Shell } from '../ui/Shell';
import { cardsIn, COLD, NOW, responseOf } from './continueFixtures';
import { textOf } from './liveFixtures';
import { renderSeeded } from './screens';
import { liveResponse } from './shellFixtures';
import { attrOf, elementAt } from './theme';
import { sessionsResponse } from './themeScreens';

// Ticket #75, spec e5-continue-screen Behaviour 1 ("Continue opens `#/continue`"), and spec L1 Behaviour 45 (All
// sessions is a tab of the Continue screen) and 49 (its subtitle). The rail is on every screen, so what the
// screen shows is read in the main column, <main>. The rail's order, its current link and the tab titles are in
// shellMarkup.test.ts and routeCodec.test.ts.

afterEach(() => {
  vi.useRealTimers();
});

/** The main column of the Shell on the route. */
function mainOf(route: Route): string {
  const markup = renderSeeded(
    [
      [['live'], liveResponse([])],
      [['sessions'], sessionsResponse()],
      [['continue'], responseOf([COLD])],
    ],
    createElement(Shell, { route }),
    NOW,
  );
  const at = /<main\b/.exec(markup)?.index;
  if (at === undefined) throw new Error('the Shell draws no main column');
  return elementAt(markup, at);
}

describe('the Continue route', () => {
  it('reads #/continue as the continue route', () => {
    expect(parseRoute('#/continue')).toEqual({ name: 'continue' });
  });

  it('draws the cards of Continue in the main column', () => {
    expect(cardsIn(mainOf({ name: 'continue' }))).toHaveLength(1);
  });
});

describe('the All sessions route', () => {
  // Spec L1 Behaviour 45: "Given the All sessions address, when it is opened, then the Continue screen is shown with the All sessions tab selected."
  it('shows the Continue screen with the All sessions tab selected', () => {
    const main = mainOf({ name: 'sessions' });

    const headings = [...main.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/g)].map((m) => textOf(m[1] ?? '').trim());
    const tabs = [...main.matchAll(/<(\w+)\b[^>]*\srole="tab"[^>]*>([\s\S]*?)<\/\1>/g)].map((m) => ({ name: textOf(m[2] ?? '').trim(), selected: attrOf(m[0], 'aria-selected') }));
    expect({ headings, tabs, table: main.includes('<table') }).toEqual({
      headings: ['continue'],
      tabs: [
        { name: 'pick up', selected: 'false' },
        { name: 'all sessions', selected: 'true' },
      ],
      table: true,
    });
  });

  // Spec ui-declutter-and-cache-actions Behaviour 49: the tab "shows the subtitle "All past sessions."".
  it('shows the subtitle All past sessions. in the main column', () => {
    expect(textOf(mainOf({ name: 'sessions' }))).toContain('all past sessions.');
  });
});

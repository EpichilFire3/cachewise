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

// Ticket #75, spec e5-continue-screen Behaviour 1 ("Continue opens `#/continue`") and 2 ("The table's screen is
// titled All sessions, in its heading and in the browser tab, and links back to Continue"). The rail's own link
// to Continue is on every screen, so the link back is looked for in the main column, <main>. The rail's order,
// its current link and the tab titles are in shellMarkup.test.ts and routeCodec.test.ts.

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
  it('heads the table All sessions', () => {
    const main = mainOf({ name: 'sessions' });

    const headings = [...main.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/g)].map((m) => textOf(m[1] ?? '').trim());
    expect({ headings, table: main.includes('<table') }).toEqual({ headings: ['all sessions'], table: true });
  });

  it('links back to Continue from the main column', () => {
    const links = [...mainOf({ name: 'sessions' }).matchAll(/<a\b[^>]*>/g)].map((m) => attrOf(m[0], 'href'));

    expect(links).toContain('#/continue');
  });
});

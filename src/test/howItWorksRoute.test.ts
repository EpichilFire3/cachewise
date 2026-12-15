import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { replayHistory } from '../core/replay';
import type { ReplayResponse } from '../server/app';
import { parseRoute, routeFragment, routeTitle, type Route } from '../ui/lib/route';
import { Shell } from '../ui/Shell';
import { T0 } from './jsonl';
import { textOf } from './liveFixtures';
import { PREFIX, PRICES, req, session } from './replayFixtures';
import { renderSeeded } from './screens';
import { NOW } from './shellFixtures';
import { attrOf } from './theme';

// Spec Behaviour 21: the rail's fifth link, "How it works", at the fragment "#/how", following the
// shell's rules for the current link and the document title ("How it works - cachewise"). That the
// rail holds the link at all is proved in shellMarkup.test.ts.

afterEach(() => {
  vi.useRealTimers();
});

function shell(route: Route): string {
  return renderSeeded([], createElement(Shell, { route }), NOW);
}

describe('How it works route', () => {
  const rows: { fragment: string; route: Route }[] = [
    { fragment: '#/how', route: { name: 'how' } },
    { fragment: '#/how/extra', route: { name: 'notFound' } },
    { fragment: '#/HOW', route: { name: 'notFound' } },
  ];

  it.each(rows)('reads "$fragment" as the $route.name route', ({ fragment, route }) => {
    expect(parseRoute(fragment)).toEqual(route);
  });

  it('writes the how page as #/how', () => {
    expect(routeFragment({ name: 'how' })).toBe('#/how');
  });

  it('titles the how route How it works - cachewise', () => {
    expect(routeTitle({ name: 'how' })).toBe('How it works - cachewise');
  });
});

describe('How it works in the rail', () => {
  it('names the link to #/how How it works', () => {
    const link = /<a\b[^>]*href="#\/how"[^>]*>([\s\S]*?)<\/a>/.exec(shell({ name: 'replay' }));

    expect(textOf(link?.[1] ?? '').trim()).toBe('how it works');
  });

  it('marks only #/how as current from the how route', () => {
    const current = [...shell({ name: 'how' }).matchAll(/<a\b[^>]*>/g)].map((m) => m[0]).filter((tag) => attrOf(tag, 'aria-current') === 'page');

    expect(current.map((tag) => attrOf(tag, 'href'))).toEqual(['#/how']);
  });

  // Behaviour 23: the screen is the one with a slider; its numbers are read in howItWorksScreen.test.ts.
  it('draws the How it works screen from the how route', () => {
    const response: ReplayResponse = { logDir: '/logs', found: true, replay: replayHistory([session([req('msg_1', T0, { write1h: PREFIX })])], PRICES), hook: { gaps: 0, unpricedGaps: 0, rows: [], inputs: { prices: {}, days: 1 } } };

    const markup = renderSeeded([[['replay'], response]], createElement(Shell, { route: { name: 'how' } }), NOW);

    expect({ slider: /<input\b[^>]*type="range"/.test(markup), noSuchPage: textOf(markup).includes('no such page.') }).toEqual({ slider: true, noSuchPage: false });
  });
});

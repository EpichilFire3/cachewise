import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseRoute, routeFragment, routeTitle, type GuideSection, type Route } from '../ui/lib/route';
import { Shell } from '../ui/Shell';
import { headings, HOME_TITLE } from './homeRig';
import { textOf } from './liveFixtures';
import { renderSeeded } from './screens';
import { NOW } from './shellFixtures';
import { attrOf } from './theme';

// Spec ui-revision Behaviour 21: a Guide screen at "#/guide"; the rail lists Guide among its seven items (order set by
// ticket #94). A section's id is the last part of its fragment (bundle); the five sections are spec
// ui-declutter-and-cache-actions Behaviour 69's, and Behaviour 26 sends the address of the former how-it-works section
// to Home. The title follows the base spec's "<Screen> - cachewise" (ledger Ruling 8); a screen name in the wrong case
// is not found (base Failure 29, Ruling 9). The Shell renders from a route value alone.

afterEach(() => {
  vi.useRealTimers();
});

function shell(route: Route): string {
  return renderSeeded([], createElement(Shell, { route }), NOW);
}

/** Every link addressed to a screen's fragment, session pages and Guide sections left out, in document order. */
function screenLinks(markup: string): string[] {
  return [...markup.matchAll(/href="(#\/[^"]*)"/g)]
    .map((m) => m[1] ?? '')
    .filter((href) => !href.startsWith('#/sessions/') && !href.startsWith('#/guide/'));
}

/** The fragments of the links that carry aria-current="page". */
function currentLinks(markup: string): string[] {
  return [...markup.matchAll(/<a\b[^>]*>/g)]
    .map((m) => m[0])
    .filter((tag) => attrOf(tag, 'aria-current') === 'page')
    .map((tag) => attrOf(tag, 'href') ?? '');
}

/** The first five links addressed to a Guide section, in document order: the jump links. */
function jumpLinks(markup: string): string[] {
  return [...markup.matchAll(/href="(#\/guide\/[^"]*)"/g)].map((m) => m[1] ?? '').slice(0, 5);
}

const JUMP_LINKS = ['#/guide/states', '#/guide/actions', '#/guide/screens', '#/guide/glossary', '#/guide/advanced'];

describe('Guide route', () => {
  const rows: { what: string; fragment: string; route: Route }[] = [
    { what: 'the guide route', fragment: '#/guide', route: { name: 'guide' } },
    { what: 'not found', fragment: '#/GUIDE', route: { name: 'notFound' } },
  ];

  it.each(rows)('reads "$fragment" as $what', ({ fragment, route }) => {
    expect(parseRoute(fragment)).toEqual(route);
  });

  const sections: { section: GuideSection; fragment: string }[] = [
    { section: 'states', fragment: '#/guide/states' },
    { section: 'actions', fragment: '#/guide/actions' },
    { section: 'screens', fragment: '#/guide/screens' },
    { section: 'glossary', fragment: '#/guide/glossary' },
    { section: 'advanced', fragment: '#/guide/advanced' },
  ];

  it.each(sections)('reads "$fragment" as the guide route at $section', ({ section, fragment }) => {
    expect(parseRoute(fragment)).toEqual({ name: 'guide', section });
  });

  it.each(sections)('writes the guide page at $section as "$fragment"', ({ section, fragment }) => {
    expect(routeFragment({ name: 'guide', section })).toBe(fragment);
  });

  it('writes the guide page as #/guide', () => {
    expect(routeFragment({ name: 'guide' })).toBe('#/guide');
  });

  it('titles the guide route Guide - cachewise', () => {
    expect(routeTitle({ name: 'guide' })).toBe('Guide - cachewise');
  });
});

describe('an address the Guide no longer has', () => {
  // Behaviour 26: "The address that named the Guide's how-it-works section lands on Home's "Warm or cold" panel."
  it('reads #/guide/how as Home at Warm or cold', () => {
    expect(parseRoute('#/guide/how')).toEqual({ name: 'home', section: 'warm-or-cold' });
  });

  it('shows Home from #/guide/how', () => {
    const titles = headings(shell(parseRoute('#/guide/how'))).filter((h) => h.level === 'h1').map((h) => h.text);

    expect(titles).toEqual([HOME_TITLE]);
  });

  // Technical constraints: "No address changes or disappears; an address whose content moved lands on the new owner."
  // The spec does not name the owner of any of these, so only that each still opens a screen is read.
  const former: { fragment: string }[] = [
    { fragment: '#/how' },
    { fragment: '#/guide/using' },
    { fragment: '#/guide/first-visit' },
    { fragment: '#/guide/live-card' },
    { fragment: '#/guide/ranges' },
    { fragment: '#/guide/hooks' },
  ];

  it.each(former)('still opens a screen from $fragment', ({ fragment }) => {
    expect(parseRoute(fragment).name).not.toBe('notFound');
  });
});

describe('Guide in the rail', () => {
  // Ticket #94, spec L1 Behaviour 21: "The rail holds seven items in this order ...: Home, Guide, Live, Continue,
  // What-if, Concept, Settings." What-if keeps the address #/replay (Behaviour 24).
  it('links home, guide, live, continue, what-if, concept and settings in that order', () => {
    expect(screenLinks(shell({ name: 'replay' }))).toEqual(['#/', '#/guide', '#/live', '#/continue', '#/replay', '#/concept', '#/settings']);
  });

  it('names the link to #/guide Guide', () => {
    const link = /<a\b[^>]*href="#\/guide"[^>]*>([\s\S]*?)<\/a>/.exec(shell({ name: 'replay' }));

    expect(textOf(link?.[1] ?? '').trim()).toBe('guide');
  });

  const currentRows: { what: string; route: Route }[] = [
    { what: 'the guide route', route: { name: 'guide' } },
    { what: 'the guide route at its glossary', route: { name: 'guide', section: 'glossary' } },
  ];

  it.each(currentRows)('marks only #/guide as current from $what', ({ route }) => {
    expect(currentLinks(shell(route))).toEqual(['#/guide']);
  });
});

describe('Guide from the shell', () => {
  it('draws the Guide jump links from #/guide', () => {
    expect(jumpLinks(shell({ name: 'guide' }))).toEqual(JUMP_LINKS);
  });
});

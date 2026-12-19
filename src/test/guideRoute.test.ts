import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseRoute, routeFragment, routeTitle, type GuideSection, type Route } from '../ui/lib/route';
import { Shell } from '../ui/Shell';
import { textOf } from './liveFixtures';
import { renderSeeded } from './screens';
import { NOW } from './shellFixtures';
import { attrOf } from './theme';

// Spec ui-revision Behaviour 21: a Guide screen at "#/guide" replaces How it works; "#/how" opens the Guide; the
// rail lists Live, Continue, Replay, Settings and Guide (order set by ticket #75). A section's id is the last part of its fragment
// ("#/guide/hooks", bundle). The title follows the base spec's "<Screen> - cachewise" (ledger Ruling 8); a screen
// name in the wrong case is not found (base Failure 29, Ruling 9). The Shell renders from a route value alone.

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

/** The first seven links addressed to a Guide section, in document order: the jump links. */
function jumpLinks(markup: string): string[] {
  return [...markup.matchAll(/href="(#\/guide\/[^"]*)"/g)].map((m) => m[1] ?? '').slice(0, 7);
}

const JUMP_LINKS = ['#/guide/using', '#/guide/first-visit', '#/guide/live-card', '#/guide/ranges', '#/guide/hooks', '#/guide/glossary', '#/guide/how'];

describe('Guide route', () => {
  const rows: { what: string; fragment: string; route: Route }[] = [
    { what: 'the guide route', fragment: '#/guide', route: { name: 'guide' } },
    { what: 'not found', fragment: '#/GUIDE', route: { name: 'notFound' } },
  ];

  it.each(rows)('reads "$fragment" as $what', ({ fragment, route }) => {
    expect(parseRoute(fragment)).toEqual(route);
  });

  // Behaviour 21: "#/how opens the Guide". Which section it opens at is not stated (Ruling 4).
  it('reads #/how as the guide route', () => {
    expect(parseRoute('#/how').name).toBe('guide');
  });

  const sections: { section: GuideSection; fragment: string }[] = [
    { section: 'using', fragment: '#/guide/using' },
    { section: 'first-visit', fragment: '#/guide/first-visit' },
    { section: 'live-card', fragment: '#/guide/live-card' },
    { section: 'ranges', fragment: '#/guide/ranges' },
    { section: 'hooks', fragment: '#/guide/hooks' },
    { section: 'glossary', fragment: '#/guide/glossary' },
    { section: 'how', fragment: '#/guide/how' },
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

describe('Guide in the rail', () => {
  // LPS-01 spec item 2: "Home is the first link of the rail, labelled "Home", and is marked as the current
  // page on Home." Ticket #75, Behaviour 1: "The rail holds five links in this order: Live, Continue, Replay,
  // Settings, Guide." Together: Home, Live, Continue, Replay, Settings, Guide.
  it('links home, live, continue, replay, settings and guide in that order', () => {
    expect(screenLinks(shell({ name: 'replay' }))).toEqual(['#/', '#/live', '#/continue', '#/replay', '#/settings', '#/guide']);
  });

  it('names the link to #/guide Guide', () => {
    const link = /<a\b[^>]*href="#\/guide"[^>]*>([\s\S]*?)<\/a>/.exec(shell({ name: 'replay' }));

    expect(textOf(link?.[1] ?? '').trim()).toBe('guide');
  });

  const currentRows: { what: string; route: Route }[] = [
    { what: 'the guide route', route: { name: 'guide' } },
    { what: 'the guide route at its hooks section', route: { name: 'guide', section: 'hooks' } },
  ];

  it.each(currentRows)('marks only #/guide as current from $what', ({ route }) => {
    expect(currentLinks(shell(route))).toEqual(['#/guide']);
  });
});

describe('Guide from the shell', () => {
  it('draws the Guide jump links from #/guide', () => {
    expect(jumpLinks(shell({ name: 'guide' }))).toEqual(JUMP_LINKS);
  });

  it('draws the Guide jump links from the route of #/how', () => {
    expect(jumpLinks(shell(parseRoute('#/how')))).toEqual(JUMP_LINKS);
  });
});

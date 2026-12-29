import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseRoute, routeFragment, routeTitle } from '../ui/lib/route';
import { Shell } from '../ui/Shell';
import { DEFINITION, HOME_TITLE, WHY } from './homeRig';
import { renderSeeded } from './screens';
import { NOW } from './shellFixtures';
import { said } from './statementText';
import { attrOf } from './theme';

// Spec e3-landing-and-setup Behaviour 1 and 2 and Failure 48: Home's address, title and place in the rail. What
// the empty fragment opens, the rail's order and the not-found screen's link are in routeCodec.test.ts and
// shellMarkup.test.ts.

afterEach(() => {
  vi.useRealTimers();
});

describe('Home address', () => {
  it('writes the home page as #/', () => {
    expect(routeFragment({ name: 'home' })).toBe('#/');
  });

  it('titles the home route Home - cachewise', () => {
    expect(routeTitle({ name: 'home' })).toBe('Home - cachewise');
  });

  const rows: { fragment: string }[] = [{ fragment: '#/home' }, { fragment: '#/setup/anything' }, { fragment: '#/no-such-page' }];

  it.each(rows)('reads "$fragment" as not found', ({ fragment }) => {
    expect(parseRoute(fragment)).toEqual({ name: 'notFound' });
  });
});

describe('Home in the shell', () => {
  const shell = (): string => renderSeeded([], createElement(Shell, { route: { name: 'home' } }), NOW);

  const linksIn = (markup: string): { href: string | undefined; current: string | undefined; text: string }[] =>
    [...markup.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/g)].map((m) => ({ href: attrOf(m[0], 'href'), current: attrOf(m[0], 'aria-current'), text: said(m[1] ?? '') }));

  it('labels the link to #/ Home', () => {
    expect(linksIn(shell()).find((link) => link.href === '#/')?.text).toBe('home');
  });

  it('marks only #/ as current', () => {
    expect(linksIn(shell()).filter((link) => link.current === 'page').map((link) => link.href)).toEqual(['#/']);
  });

  // Spec ui-declutter-and-cache-actions Behaviour 27: the title and, under it in this order, the why and the definition.
  it('draws the title, the why and the definition in that order', () => {
    const text = said(shell());
    const places = [HOME_TITLE, WHY, DEFINITION].map((part) => text.indexOf(part));

    expect({ missing: places.filter((at) => at < 0).length, places }).toEqual({ missing: 0, places: [...places].sort((a, b) => a - b) });
  });
});

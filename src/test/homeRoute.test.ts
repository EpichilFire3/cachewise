import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseRoute, routeFragment, routeTitle } from '../ui/lib/route';
import { Shell } from '../ui/Shell';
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

  it('draws the opening', () => {
    expect(said(shell())).toContain('cachewise shows the clock, what coming back will cost, and what to do before you walk away.');
  });
});

import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Shell } from '../ui/Shell';
import { routeFragment } from '../ui/lib/route';
import { textOf } from './liveFixtures';
import { renderSeeded } from './screens';
import { NOW as SHELL_NOW } from './shellFixtures';
import { attrOf, declared, elementOf, firstOpenTag, openAncestors, rules, rulesCovering, words, type El, type Rule } from './theme';
import { detailMarkup, sessionsMarkup, view } from './themeScreens';

// Tickets #21 and #23 (a browser pass on the theme; no spec, the ticket bodies are the authority). Every
// link that is not in the rail takes the accent colour, the not-found page's "Go to Home" link among
// them; a session name is left-aligned, and since ticket #94 it is a link. Ticket #48 (ui-revision
// Behaviour 7 and 10) supersedes the rest: a figure cell does not wrap, and Back to Sessions is a link.
// The theme's stylesheet is read as text and matched against the markup the screens render.

afterEach(() => {
  vi.useRealTimers();
});

function notFoundMarkup(): string {
  return renderSeeded([], createElement(Shell, { route: { name: 'notFound' } }), SHELL_NOW);
}

/** The opening tag of the first link whose text contains the phrase. */
function linkWith(markup: string, phrase: string): El {
  const link = [...markup.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/g)].find((m) => textOf(m[1] ?? '').includes(phrase));
  return elementOf(firstOpenTag(link?.[0] ?? ''));
}

/**
 * True when the compound's only pseudo-classes are the link states, :is, :where and :not: a browser
 * applies :link, :visited and :any-link to every link, so a rule carrying them is still the link rule.
 */
function linkStateOnly(compound: string): boolean {
  return !compound.replace(/:(?:is|where|not)\((?:[^()]|\([^()]*\))*\)/g, '').replace(/:(?:link|visited|any-link)\b/g, '').includes(':');
}

/** Unconditional rules whose selector's last compound covers the link, link-state pseudo-classes allowed. */
const linkRules = (el: El): Rule[] => rulesCovering(el, linkStateOnly);

/** A cost cell's short form, lowercased by textOf: "80.8k tokens, $0.15 to $0.24" or "80.8k tokens, no price". */
const COST_CELL = /^\d[\d,.]*[km]? tokens, (?:\$\d|no price)/;

/** The td cells holding a figure: a cost's short form, a money figure ("$..." or "-$...") or a token count ("... tokens"). */
function figureCells(markup: string): { text: string; el: El }[] {
  return [...markup.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)]
    .map((m) => ({ text: textOf(m[1] ?? '').trim(), el: elementOf(firstOpenTag(m[0])) }))
    .filter((cell) => COST_CELL.test(cell.text) || /^-?\$\d/.test(cell.text) || /\d tokens$/.test(cell.text));
}

describe('links', () => {
  const targets: { name: string; el: () => El }[] = [
    { name: 'a plain link', el: () => ({ tag: 'a', classes: [], attrs: ['href'] }) },
    { name: "the not-found page's Go to Home link", el: () => linkWith(notFoundMarkup(), 'go to home') },
  ];

  it.each(targets)('colours $name in the accent colour', ({ el }) => {
    expect(declared(linkRules(el()), ['color'])).toContain('var(--accent)');
  });
});

/**
 * The text-align values in force on the last element of a chain of open tags: those of the nearest
 * element a rule gives one, else the initial value, start. A selector counts only when every class it
 * names is on one of those elements.
 */
function alignmentOf(chain: El[]): string[] {
  const present = new Set(chain.flatMap((el) => el.classes));
  const reachable = rules.map((rule) => ({
    ...rule,
    selectors: rule.selectors.filter((s) => [...s.replace(/:not\([^)]*\)/g, '').matchAll(/\.([\w-]+)/g)].every((m) => present.has(m[1] ?? ''))),
  }));
  for (const el of [...chain].reverse()) {
    const own = declared(rulesCovering(el, undefined, undefined, reachable), ['text-align']).filter((v) => v !== 'inherit' && v !== 'unset');
    if (own.length > 0) return own;
  }
  return ['start'];
}

describe('session names', () => {
  // Ticket #94, Behaviour 13: "Anything that navigates is a link with an address."
  it('left-aligns the session name link in the Sessions table', () => {
    const markup = sessionsMarkup();
    const address = routeFragment({ name: 'session', id: view.id });
    const link = [...markup.matchAll(/<a\b[^>]*>/g)].find((m) => attrOf(m[0], 'href') === address);
    const open = openAncestors(markup, link?.index ?? 0);
    const inCell = open.some((el) => el.tag === 'td');
    const aligns = alignmentOf([...open, elementOf(link?.[0] ?? '')]);

    expect({ link: link !== undefined, inCell, left: aligns.every((v) => v === 'left' || v === 'start'), aligns }).toMatchObject({
      link: true,
      inCell: true,
      left: true,
    });
  });
});

describe('figure cells', () => {
  const screens: { name: string; markup: () => string }[] = [
    { name: 'the Sessions table', markup: sessionsMarkup },
    { name: 'the session detail', markup: detailMarkup },
  ];

  // ui-revision Behaviour 7: numeric cells do not wrap, at every width, so an unconditional rule forbids it.
  it.each(screens)('keeps every figure cell of $name from wrapping', ({ markup }) => {
    const cells = figureCells(markup());
    const wrapping = cells.filter(
      (cell) =>
        !declared(rulesCovering(cell.el), ['white-space', 'text-wrap', 'text-wrap-mode']).some((value) => words(value).includes('nowrap')),
    );

    expect({ found: cells.length > 0, wrapping: wrapping.map((cell) => cell.text) }).toEqual({ found: true, wrapping: [] });
  });
});

describe('back link', () => {
  // ui-revision Behaviour 10: Back to Sessions is a link.
  it('draws Back to Sessions as a link with an href', () => {
    const el = linkWith(detailMarkup(), 'back to sessions');

    expect({ link: el.tag === 'a', href: el.attrs.includes('href') }).toEqual({ link: true, href: true });
  });
});

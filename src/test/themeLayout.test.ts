import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Shell } from '../ui/Shell';
import { chainAt, inheritedAt } from './controlRig';
import { textOf } from './liveFixtures';
import { renderSeeded } from './screens';
import { NOW as SHELL_NOW } from './shellFixtures';
import { attrOf, declared, elementOf, firstOpenTag, rulesCovering, words, type El, type Rule } from './theme';
import { detailMarkup, nameLinkAt, sessionsMarkup } from './themeScreens';

// Tickets #21 and #23 (a browser pass on the theme; no spec, the ticket bodies are the authority). Every
// link that is not in the rail takes the accent colour, the not-found page's "Go to Home" link among
// them; a session name is left-aligned, and since ticket #94 it is a link. Ticket #48 (ui-revision
// Behaviour 7) supersedes the rest: a figure cell does not wrap. The way back is the breadcrumb's All sessions, a link
// (spec ui-declutter-and-cache-actions Behaviour 51).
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

/** A cost cell, lowercased by textOf: "~$1.06", "<$0.01", a signed difference or "no price" (spec ui-declutter Behaviour 3 and 5, ticket #93). */
const COST_CELL = /^(?:~\$\d|<\$0\.01|[+-]?\$\d|no price)/;

/** A token cell: a rounded count, its unit in the column header (Behaviour 2). */
const TOKEN_CELL = /^\d[\d.]*[km]$/;

/** The td cells holding a figure: a cost or a rounded token count. */
function figureCells(markup: string): { text: string; el: El }[] {
  return [...markup.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)]
    .map((m) => ({ text: textOf(m[1] ?? '').trim(), el: elementOf(firstOpenTag(m[0])) }))
    .filter((cell) => COST_CELL.test(cell.text) || TOKEN_CELL.test(cell.text));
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

describe('session names', () => {
  // Ticket #94, Behaviour 13: "Anything that navigates is a link with an address."
  it('left-aligns the session name link in the Sessions table', () => {
    const markup = sessionsMarkup();
    const at = nameLinkAt(markup);
    const chain = chainAt(markup, at);
    const inCell = chain.some((el) => el.tag === 'td');
    const align = inheritedAt(chain, ['text-align']) ?? 'start';

    expect({ link: at >= 0, inCell, left: align === 'left' || align === 'start', align }).toMatchObject({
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

describe('breadcrumb', () => {
  // Spec ui-declutter-and-cache-actions Behaviour 51: "when the breadcrumb's first part is pressed, then the All sessions
  // tab is shown"; the tab's address is #/sessions.
  it('links its All sessions to the address of the All sessions tab', () => {
    const links = [...detailMarkup().matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/g)].filter((m) => textOf(m[1] ?? '').includes('all sessions'));

    expect([...new Set(links.map((m) => attrOf(firstOpenTag(m[0]), 'href')))]).toEqual(['#/sessions']);
  });
});

import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Shell } from '../ui/Shell';
import { textOf } from './liveFixtures';
import { renderSeeded } from './screens';
import { NOW as SHELL_NOW } from './shellFixtures';
import { compoundCovers, declared, elementOf, firstOpenTag, lastCompound, rules, rulesCovering, words, type El, type Rule } from './theme';
import { buttonInCell, buttonWith, detailMarkup, sessionsMarkup } from './themeScreens';

// Tickets #21 and #23 (a browser pass on the theme; no spec, the ticket bodies are the authority). Every
// link that is not in the rail takes the accent colour, the not-found page's "Go to Live" link among
// them; a session name drawn as a button is left-aligned; a numeric table cell wraps as it did before
// #21, no rule covering one forbids wrapping (#23 took back the no-wrap rule); the "Back to Sessions"
// button sits one spacing unit above the heading below it.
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

/** The td cells holding a figure: a money figure ("$..." or "-$...") or a token count ("... tokens"). */
function figureCells(markup: string): { text: string; el: El }[] {
  return [...markup.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)]
    .map((m) => ({ text: textOf(m[1] ?? '').trim(), el: elementOf(firstOpenTag(m[0])) }))
    .filter((cell) => /^-?\$\d/.test(cell.text) || /\d tokens$/.test(cell.text));
}

/** The bottom margins the rules declare, shorthands read by their position. */
function bottomMargins(from: Rule[]): string[] {
  return from.flatMap((rule) =>
    rule.decls.flatMap(([prop, value]) => {
      const w = words(value);
      if (prop === 'margin-bottom' || prop === 'margin-block-end') return [value.toLowerCase()];
      if (prop === 'margin') return [(w.length >= 3 ? w[2] : w[0]) ?? ''];
      if (prop === 'margin-block') return [(w.length >= 2 ? w[1] : w[0]) ?? ''];
      return [];
    }),
  );
}

describe('links', () => {
  const targets: { name: string; el: () => El }[] = [
    { name: 'a plain link', el: () => ({ tag: 'a', classes: [], attrs: ['href'] }) },
    { name: "the not-found page's Go to Live link", el: () => linkWith(notFoundMarkup(), 'go to live') },
  ];

  it.each(targets)('colours $name in the accent colour', ({ el }) => {
    expect(declared(linkRules(el()), ['color'])).toContain('var(--accent)');
  });
});

describe('session names', () => {
  it('left-aligns a session name button in the Sessions table', () => {
    const aligns = declared(rulesCovering(buttonInCell(sessionsMarkup(), 'td')), ['text-align']);

    expect({ left: aligns.some((v) => v === 'left' || v === 'start'), aligns }).toMatchObject({ left: true });
  });
});

describe('figure cells', () => {
  const screens: { name: string; markup: () => string }[] = [
    { name: 'the Sessions table', markup: sessionsMarkup },
    { name: 'the session detail', markup: detailMarkup },
  ];

  it.each(screens)('lets every figure cell of $name wrap', ({ markup }) => {
    const cells = figureCells(markup());
    const forbidding = cells.filter((cell) =>
      declared(rulesCovering(cell.el), ['white-space', 'text-wrap', 'text-wrap-mode']).some((value) => words(value).includes('nowrap')),
    );

    expect({ found: cells.length > 0, forbidding: forbidding.map((cell) => cell.text) }).toEqual({ found: true, forbidding: [] });
  });
});

/**
 * Rules inside an @media whose selector's last compound covers the element and carries no state
 * pseudo-class (:is, :where and :not allowed), the conditional counterpart of rulesCovering.
 */
function mediaRulesCovering(el: El): Rule[] {
  return rules.filter(
    (rule) =>
      rule.media !== null &&
      rule.selectors.some((s) => {
        const compound = lastCompound(s);
        const stateless = !compound.replace(/:(?:is|where|not)\((?:[^()]|\([^()]*\))*\)/g, '').includes(':');
        return stateless && compoundCovers(compound, el);
      }),
  );
}

describe('figure cells under a media query', () => {
  const screens: { name: string; markup: () => string }[] = [
    { name: 'the Sessions table', markup: sessionsMarkup },
    { name: 'the session detail', markup: detailMarkup },
  ];

  it.each(screens)('lets every figure cell of $name wrap at every screen width', ({ markup }) => {
    const cells = figureCells(markup());
    const forbidding = cells.filter((cell) =>
      declared(mediaRulesCovering(cell.el), ['white-space', 'text-wrap', 'text-wrap-mode']).some((value) => words(value).includes('nowrap')),
    );

    expect({ found: cells.length > 0, forbidding: forbidding.map((cell) => cell.text) }).toEqual({ found: true, forbidding: [] });
  });
});

describe('back button', () => {
  it('leaves one spacing unit below the Back to Sessions button', () => {
    expect(bottomMargins(rulesCovering(buttonWith(detailMarkup(), 'back to sessions')))).toContain('var(--space)');
  });
});

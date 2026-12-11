import { describe, expect, it } from 'vitest';
import { css, declared, lastCompound, resolve, rootVars, rules, splitTop, unconditional, type Rule } from './theme';

// Spec Behaviour 4: system font stacks only. Headings (levels 1 to 3) and numeric cells use the stack
// that starts with Bahnschrift, body text the one that starts with 'Segoe UI Variable Text', the hook
// snippet the one that starts with ui-monospace. Four sizes: body 1rem, level-3 heading 1.125rem,
// level-2 1.5rem, level-1 2.25rem; no size outside that scale; no font file requested. Which rules
// are the heading, numeric-cell and body rules is Ruling 4. A var() is read through the root rule.

const FIGURES = "bahnschrift, din alternate, roboto condensed, arial narrow, sans-serif";
const BODY = 'segoe ui variable text, segoe ui, system-ui, -apple-system, roboto, helvetica neue, sans-serif';
const MONO = 'ui-monospace, cascadia mono, consolas, dejavu sans mono, monospace';

const vars = rootVars(unconditional);

/** A font-family value as a normalised stack: var() resolved, quotes dropped, lower case, ", " between names. */
function stack(value: string): string {
  return splitTop(resolve(value.toLowerCase(), vars), ',')
    .map((name) => name.replace(/^["']|["']$/g, '').trim())
    .join(', ');
}

function stacksOf(from: Rule[]): Set<string> {
  return new Set(declared(from, ['font-family']).map(stack));
}

function rulesEndingIn(heading: string): Rule[] {
  const pattern = new RegExp(`^${heading}(?![\\w-])`);
  return rules.filter((rule) => rule.media === null && rule.selectors.some((s) => pattern.test(lastCompound(s))));
}

const headings: { heading: string; size: string }[] = [
  { heading: 'h1', size: '2.25rem' },
  { heading: 'h2', size: '1.5rem' },
  { heading: 'h3', size: '1.125rem' },
];

describe('theme type', () => {
  it.each(headings)('sets $heading in the Bahnschrift stack', ({ heading }) => {
    expect(stacksOf(rulesEndingIn(heading))).toEqual(new Set([FIGURES]));
  });

  it.each(headings)('sizes $heading at $size', ({ heading, size }) => {
    const sizes = new Set(declared(rulesEndingIn(heading), ['font-size']).map((v) => resolve(v, vars).trim()));

    expect(sizes).toEqual(new Set([size]));
  });

  // Numeric cells are the rule declaring both tabular figures and right alignment (Ruling 4).
  it('sets numeric cells in the Bahnschrift stack', () => {
    const numeric = rules.filter(
      (rule) =>
        rule.media === null &&
        declared([rule], ['font-variant-numeric']).some((v) => v.includes('tabular-nums')) &&
        declared([rule], ['text-align']).includes('right'),
    );
    const selectors = numeric.flatMap((rule) => rule.selectors);
    const sameSelector = rules.filter((rule) => rule.media === null && rule.selectors.some((s) => selectors.includes(s)));

    expect(stacksOf(sameSelector)).toEqual(new Set([FIGURES]));
  });

  it('sets body text in the Segoe UI Variable Text stack', () => {
    const page = rules.filter((rule) => rule.media === null && rule.selectors.some((s) => ['body', 'html', ':root'].includes(s)));

    expect(stacksOf(page)).toEqual(new Set([BODY]));
  });

  // Ruling 17: the snippet's selector is not in the bundle; the stack is checked as declared.
  it('declares the ui-monospace stack for the hook snippet', () => {
    expect([...stacksOf(rules)]).toContain(MONO);
  });

  it('declares no font size outside 1rem, 1.125rem, 1.5rem and 2.25rem', () => {
    const sizes = new Set(
      declared(rules, ['font-size'])
        .map((v) => resolve(v, vars).trim())
        .filter((v) => !['inherit', 'initial', 'unset'].includes(v)),
    );

    expect([...sizes].filter((v) => !['1rem', '1.125rem', '1.5rem', '2.25rem'].includes(v))).toEqual([]);
  });

  it('requests no font file', () => {
    expect(css).not.toMatch(/@font-face|@import/);
  });
});

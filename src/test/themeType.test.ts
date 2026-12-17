import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { css, declared, lastCompound, resolve, rootVars, rules, rulesCovering, splitTop, unconditional, type Rule } from './theme';

// Spec Behaviour 3 and Failure 28 (ui-revision): the type is Archivo, one variable font file served by
// cachewise, loaded with swap, falling back to the system sans-serif stack when the file fails to load.
// Body text is at normal width; headings and every figure in a numeric cell are semi-condensed by the
// font's width axis (font-stretch below 100%); numeric cells use tabular figures. The scale is body 1rem,
// small 0.875rem, h3 1.125rem, h2 1.5rem, h1 2.25rem. No request to a font service. The hook snippet
// keeps the ui-monospace stack. A var() is read through the root rule.

const MONO = 'ui-monospace, cascadia mono, consolas, dejavu sans mono, monospace';
const SCALE = ['0.875rem', '1rem', '1.125rem', '1.5rem', '2.25rem'];
const KEYWORD_STRETCH: Record<string, number> = {
  'ultra-condensed': 50,
  'extra-condensed': 62.5,
  condensed: 75,
  'semi-condensed': 87.5,
  normal: 100,
  'semi-expanded': 112.5,
  expanded: 125,
  'extra-expanded': 150,
  'ultra-expanded': 200,
};

const vars = rootVars(unconditional);

/** A font-family value as a normalised stack: var() resolved, quotes dropped, lower case, ", " between names. */
function stack(value: string): string {
  return splitTop(resolve(value.toLowerCase(), vars), ',')
    .map((name) => name.replace(/^["']|["']$/g, '').trim())
    .join(', ');
}

function stacksOf(from: Rule[]): string[] {
  return [...new Set(declared(from, ['font-family']).map(stack))];
}

/** An Archivo stack: Archivo first, the generic sans-serif last (Failure 28's fallback). */
function archivoStack(value: string): boolean {
  return value.startsWith('archivo') && value.endsWith('sans-serif');
}

/** The page rules: body, html and :root, outside any @media. */
const page = rules.filter((rule) => rule.media === null && rule.selectors.some((s) => ['body', 'html', ':root'].includes(s)));

/** The stacks the rules declare, or the page's when they declare none (the family is inherited). */
function resolvedStacks(from: Rule[]): string[] {
  const own = stacksOf(from);
  return own.length > 0 ? own : stacksOf(page);
}

/** The font-stretch percentages the rules declare, keywords read as their CSS percentages. */
function stretches(from: Rule[]): number[] {
  return declared(from, ['font-stretch', 'font-width']).flatMap((value) => {
    const v = resolve(value, vars).trim();
    const keyword = KEYWORD_STRETCH[v];
    if (keyword !== undefined) return [keyword];
    const pct = /^(\d*\.?\d+)%$/.exec(v)?.[1];
    return pct === undefined ? [] : [Number(pct)];
  });
}

const condensed = (from: Rule[]): boolean => stretches(from).some((p) => p > 0 && p < 100);

function rulesEndingIn(heading: string): Rule[] {
  const pattern = new RegExp(`^${heading}(?![\\w-])`);
  return rules.filter((rule) => rule.media === null && rule.selectors.some((s) => pattern.test(lastCompound(s))));
}

const headings: { heading: string; size: string }[] = [
  { heading: 'h1', size: '2.25rem' },
  { heading: 'h2', size: '1.5rem' },
  { heading: 'h3', size: '1.125rem' },
];

/** The @font-face blocks of the stylesheet, each body as text. */
function fontFaces(): string[] {
  return [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((m) => m[1] ?? '');
}

function faceDecl(body: string, prop: string): string {
  return (new RegExp(`(?:^|[;\\s])${prop}\\s*:\\s*([^;]+)`, 'i').exec(body)?.[1] ?? '').trim();
}

function urlsOf(src: string): string[] {
  return [...src.matchAll(/url\(\s*["']?([^"')]+?)["']?\s*\)/g)].map((m) => m[1] ?? '');
}

const STYLES_URL = new URL('../ui/styles.css', import.meta.url);

describe('theme type', () => {
  it.each(headings)('sets $heading in the Archivo stack, semi-condensed', ({ heading }) => {
    const own = rulesEndingIn(heading);
    const stacks = resolvedStacks(own);

    expect({ archivo: stacks.length > 0 && stacks.every(archivoStack), condensed: condensed(own), stacks }).toMatchObject({
      archivo: true,
      condensed: true,
    });
  });

  it.each(headings)('sizes $heading at $size', ({ heading, size }) => {
    const sizes = new Set(declared(rulesEndingIn(heading), ['font-size']).map((v) => resolve(v, vars).trim()));

    expect(sizes).toEqual(new Set([size]));
  });

  // Numeric cells are the td cells carrying the class num (bundle seam).
  it('sets numeric cells in the Archivo stack, semi-condensed, with tabular figures', () => {
    const covering = rulesCovering({ tag: 'td', classes: ['num'], attrs: ['class'] });
    const stacks = resolvedStacks(covering);
    const tabular =
      declared(covering, ['font-variant-numeric']).some((v) => v.includes('tabular-nums')) ||
      declared(covering, ['font-feature-settings']).some((v) => /["']tnum["']/.test(v));

    expect({ archivo: stacks.length > 0 && stacks.every(archivoStack), condensed: condensed(covering), tabular, stacks }).toMatchObject({
      archivo: true,
      condensed: true,
      tabular: true,
    });
  });

  it('sets body text in the Archivo stack ending in sans-serif, at normal width', () => {
    const stacks = stacksOf(page);

    expect({ archivo: stacks.length > 0 && stacks.every(archivoStack), condensed: condensed(page), stacks }).toMatchObject({
      archivo: true,
      condensed: false,
    });
  });

  // Ruling 17: the snippet's selector is not in the bundle; the stack is checked as declared.
  it('declares the ui-monospace stack for the hook snippet', () => {
    expect(stacksOf(rules)).toContain(MONO);
  });

  it('declares no font size outside 0.875rem, 1rem, 1.125rem, 1.5rem and 2.25rem', () => {
    const sizes = new Set(
      declared(rules, ['font-size'])
        .map((v) => resolve(v, vars).trim())
        .filter((v) => !['inherit', 'initial', 'unset'].includes(v)),
    );

    expect([...sizes].filter((v) => !SCALE.includes(v))).toEqual([]);
  });

  it('declares one Archivo font face from a local file, loaded with swap', () => {
    const archivo = fontFaces().filter((body) => faceDecl(body, 'font-family').toLowerCase().includes('archivo'));
    const urls = archivo.flatMap((body) => urlsOf(faceDecl(body, 'src')));
    const local = urls.filter((u) => !/^(https?:)?\/\//i.test(u) && !u.startsWith('/') && !u.startsWith('data:'));
    const present = local.filter((u) => existsSync(fileURLToPath(new URL(u, STYLES_URL))));

    expect({
      faces: archivo.length,
      found: urls.length > 0,
      missing: urls.filter((u) => !present.includes(u)),
      display: archivo.map((body) => faceDecl(body, 'font-display').toLowerCase()),
    }).toEqual({ faces: 1, found: true, missing: [], display: ['swap'] });
  });

  it('requests no font from another server', () => {
    const remote = fontFaces()
      .flatMap((body) => urlsOf(faceDecl(body, 'src')))
      .filter((u) => /^(https?:)?\/\//i.test(u));

    expect({ imports: /@import/.test(css), remote }).toEqual({ imports: false, remote: [] });
  });
});

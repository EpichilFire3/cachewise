import { describe, expect, it } from 'vitest';
import { inMedia, readRepoFile, rootVars, rules, unconditional } from './theme';

// Spec Behaviour 1, 2, 3 and Failure 37: the theme's colours as custom properties on the root rule,
// the dark values under prefers-color-scheme: dark (the heat ramp the same in both), the page
// declaring both schemes, and every text token at 4.5:1 or better (WCAG 2 relative luminance)
// against bg and panel. Every listed value already reaches 4.5:1 (Ruling 1), so every listed value
// is asserted as written. The light values sit outside any media query, so a browser without scheme
// queries gets them (Failure 37).

const NAMES = [
  'bg', 'panel', 'head', 'line', 'fg', 'muted', 'accent', 'warm', 'cold', 'uncached',
  'heat-0', 'heat-1', 'heat-2', 'heat-3', 'heat-4', 's0', 's1', 's2', 's3', 's4', 's5',
] as const;

type Palette = Record<(typeof NAMES)[number], string>;

const HEAT = { 'heat-0': '#2b2a6b', 'heat-1': '#7a2a8f', 'heat-2': '#c43a6e', 'heat-3': '#ec7a2c', 'heat-4': '#f6c443' };

const LIGHT: Palette = {
  bg: '#eceef3',
  panel: '#f9fafc',
  head: '#e0e4ec',
  line: '#c5cad6',
  fg: '#1b1e2b',
  muted: '#5b6275',
  accent: '#0e6b74',
  warm: '#b4470c',
  cold: '#3b3a98',
  uncached: '#5b6275',
  ...HEAT,
  s0: '#0e6b74',
  s1: '#b4470c',
  s2: '#3b3a98',
  s3: '#a3246b',
  s4: '#6b7a1e',
  s5: '#5b6275',
};

const DARK: Palette = {
  bg: '#14161f',
  panel: '#1c1f2b',
  head: '#242838',
  line: '#363b4d',
  fg: '#e6e8ef',
  muted: '#9aa1b5',
  accent: '#5fc4cf',
  warm: '#f6a04a',
  cold: '#9d9bf0',
  uncached: '#9aa1b5',
  ...HEAT,
  s0: '#5fc4cf',
  s1: '#f6a04a',
  s2: '#9d9bf0',
  s3: '#ee7fb5',
  s4: '#b9cc5a',
  s5: '#9aa1b5',
};

const lightVars = rootVars(unconditional);
const darkVars = { ...lightVars, ...rootVars(inMedia(/prefers-color-scheme\s*:\s*dark/)) };

function pick(vars: Record<string, string>): Record<string, string | undefined> {
  return Object.fromEntries(NAMES.map((name) => [name, vars[name]]));
}

/** WCAG 2 relative luminance of a #rgb or #rrggbb colour. */
function luminance(hex: string): number {
  const digits = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim())?.[1];
  if (digits === undefined) throw new Error(`not a hex colour: ${hex}`);
  const full = digits.length === 3 ? [...digits].map((d) => d + d).join('') : digits;
  const [r, g, b] = [0, 2, 4].map((at) => {
    const c = parseInt(full.slice(at, at + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
}

function ratio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
}

const TEXT_TOKENS = ['fg', 'muted', 'accent', 'warm', 'cold'];
const CANVASES = ['bg', 'panel'];

describe('theme colours', () => {
  it('declares the light values in the root rule outside any media query', () => {
    expect(pick(lightVars)).toEqual(LIGHT);
  });

  it('declares the dark values under prefers-color-scheme: dark, with the heat ramp unchanged', () => {
    expect(pick(darkVars)).toEqual(DARK);
  });

  // Ruling 3: a color-scheme meta in the page or a color-scheme property on the root rule.
  it('declares support for both colour schemes', () => {
    const page = readRepoFile('../../index.html');
    const metas = [...page.matchAll(/<meta\b[^>]*>/gi)]
      .map((m) => m[0])
      .filter((tag) => /\sname=["']color-scheme["']/i.test(tag))
      .map((tag) => /\scontent=["']([^"']*)["']/i.exec(tag)?.[1] ?? '');
    const properties = rules
      .filter((rule) => rule.media === null && rule.selectors.some((s) => s === ':root' || s === 'html'))
      .flatMap((rule) => rule.decls.filter(([p]) => p === 'color-scheme').map(([, v]) => v));
    const schemes = [...metas, ...properties].map((v) => v.toLowerCase().split(/\s+/).filter((w) => w === 'light' || w === 'dark').sort().join(' '));

    expect(schemes).toContain('dark light');
  });

  const schemes: { scheme: string; vars: Record<string, string> }[] = [
    { scheme: 'light', vars: lightVars },
    { scheme: 'dark', vars: darkVars },
  ];

  it.each(schemes)('keeps every text token at 4.5:1 or better against bg and panel in the $scheme scheme', ({ vars }) => {
    const pairs = TEXT_TOKENS.flatMap((text) => CANVASES.map((canvas) => ({ pair: `${text} on ${canvas}`, ratio: ratio(vars[text] ?? '', vars[canvas] ?? '') })));

    expect(pairs.filter((p) => p.ratio < 4.5)).toEqual([]);
  });
});

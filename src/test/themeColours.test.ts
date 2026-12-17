import { describe, expect, it } from 'vitest';
import { contrast, inMedia, readRepoFile, resolve, rgbOf, rootVars, rules, unconditional } from './theme';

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
  s0: '#026058',
  s1: '#803100',
  s2: '#7281fb',
  s3: '#5937af',
  s4: '#d0750a',
  s5: '#8c8c8c',
};

// ui-revision Behaviour 36 (Addendum 1 of the spec): the dark fourth series colour s3 is the one value of
// the Thermograph palette that changes, so it is not pinned here; it is asserted by what the spec says of it.
const DARK: Omit<Palette, 's3'> = {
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
  s0: '#3c9b90',
  s1: '#cd632d',
  s2: '#886de9',
  s4: '#eeaafe',
  s5: '#e4e4e4',
};

const lightVars = rootVars(unconditional);
const darkVars = { ...lightVars, ...rootVars(inMedia(/prefers-color-scheme\s*:\s*dark/)) };

function pick(vars: Record<string, string>): Record<string, string | undefined> {
  return Object.fromEntries(NAMES.map((name) => [name, vars[name]]));
}

const TEXT_TOKENS = ['fg', 'muted', 'accent', 'warm', 'cold'];
const CANVASES = ['bg', 'panel'];

describe('theme colours', () => {
  it('declares the light values in the root rule outside any media query', () => {
    expect(pick(lightVars)).toEqual(LIGHT);
  });

  it('declares the dark values under prefers-color-scheme: dark, with the heat ramp unchanged', () => {
    const kept = Object.fromEntries(Object.entries(pick(darkVars)).filter(([name]) => name !== 's3'));

    expect(kept).toEqual(DARK);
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
    const pairs = TEXT_TOKENS.flatMap((text) => CANVASES.map((canvas) => ({ pair: `${text} on ${canvas}`, ratio: contrast(vars[text] ?? '', vars[canvas] ?? '') })));

    expect(pairs.filter((p) => p.ratio < 4.5)).toEqual([]);
  });
});

/** Colour literals in a declaration value: #rgb, #rgba, #rrggbb, #rrggbbaa, rgb() and hsl() with or without alpha. */
function colourLiterals(value: string): string[] {
  return value.match(/#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b|\b(?:rgba?|hsla?)\([^)]*\)/gi) ?? [];
}

/** sRGB channels of a colour literal, each 0 to 1, alpha dropped. */
function channelsOf(literal: string): [number, number, number] {
  const text = literal.trim().toLowerCase();
  if (text.startsWith('#')) {
    const digits = text.slice(1);
    return rgbOf(`#${digits.length === 4 || digits.length === 8 ? digits.slice(0, digits.length === 4 ? 3 : 6) : digits}`);
  }
  const args = (/\(([^)]*)\)/.exec(text)?.[1] ?? '').split(/[\s,/]+/).filter((a) => a !== '');
  if (text.startsWith('rgb')) {
    const channel = (a: string | undefined): number => (a?.endsWith('%') === true ? Number.parseFloat(a) / 100 : Number.parseFloat(a ?? '0') / 255);
    return [channel(args[0]), channel(args[1]), channel(args[2])];
  }
  const hue = Number.parseFloat(args[0] ?? '0') * (args[0]?.endsWith('turn') === true ? 360 : 1);
  const s = Number.parseFloat(args[1] ?? '0') / 100;
  const l = Number.parseFloat(args[2] ?? '0') / 100;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number): number => {
    const k = (n + hue / 30) % 12;
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [f(0), f(8), f(4)];
}

/** The HSL hue in degrees, 0 to 360, or null for a colour with no saturation. */
function hueOf(literal: string): number | null {
  const [r, g, b] = channelsOf(literal);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d < 1e-9) return null;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

function hexFrom(literal: string): string {
  return `#${channelsOf(literal)
    .map((c) => Math.round(c * 255).toString(16).padStart(2, '0'))
    .join('')}`;
}

const isGreen = (hue: number | null): boolean => hue !== null && hue >= 75 && hue <= 160;

// ui-revision Behaviour 36 (Addendum 1): "no colour in either scheme has an HSL hue from 75 to 160 degrees
// (green). The dark fourth series colour is the only one that does today; it is replaced by a colour outside
// that range that reaches 4.5:1 against bg and panel." Behaviour 4: "No green is used anywhere."
describe('no green', () => {
  it('declares no colour with an HSL hue from 75 to 160 degrees in either scheme', () => {
    const greens = rules
      .flatMap((rule) => rule.decls.flatMap(([, value]) => colourLiterals(value)))
      .filter((literal) => isGreen(hueOf(literal)));

    expect(greens).toEqual([]);
  });

  const darkS3 = (): string => resolve(darkVars.s3 ?? '', darkVars).trim();

  it('replaces the dark fourth series colour with a colour that has a hue outside 75 to 160 degrees', () => {
    const value = darkS3();
    const literals = colourLiterals(value);
    const hue = literals.length === 1 ? hueOf(value) : null;

    expect({
      colour: literals.length === 1,
      hued: hue !== null,
      green: isGreen(hue),
      replaced: literals.length === 1 && hexFrom(value) !== '#8ced77',
    }).toEqual({ colour: true, hued: true, green: false, replaced: true });
  });

  it('keeps the dark fourth series colour at 4.5:1 or better against the dark bg and panel', () => {
    const s3 = hexFrom(darkS3());
    const ratios = CANVASES.map((canvas) => ({ canvas, ratio: contrast(s3, darkVars[canvas] ?? '') }));

    expect(ratios.filter((r) => !(r.ratio >= 4.5))).toEqual([]);
  });
});

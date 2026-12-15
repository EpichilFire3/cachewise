import { describe, expect, it } from 'vitest';
import { declared, inMedia, lastCompound, readRepoFile, resolve, rootVars, rules, rulesOf, unconditional, type Rule } from './theme';

// Ticket #20, criteria 1 and 2. The theme's colours are read from src/ui/styles.css: the light values
// on the root rule outside any media query, the dark values under prefers-color-scheme: dark.
// Criterion 1: in either scheme every pair of the six series colours (--s0 to --s5) differs by a
// CIEDE2000 difference of at least 15 under normal vision and simulated protanopia, deuteranopia and
// tritanopia (Machado 2009, severity 1, applied to linear sRGB and clamped), and each series colour is
// at least 3:1 (WCAG 2) against the panel.
// Criterion 2: the warning line, drawn through the .warn rule's color, is neither the cold nor the warm
// colour and reaches 4.5:1 against the canvas (bg) and the panel in both schemes. The ticket's "a colour
// of its own that is not on the heat ramp" is asserted against heat-0 to heat-4.
// Criterion 3: in the dark scheme the working and cold state dots of src/ui/shell.css, painted by the
// background of .shell-dot-working and .shell-dot-cold through custom properties whose dark values sit in
// the theme's prefers-color-scheme: dark rule, differ by at least 15 under the same four vision types.

const inDark = inMedia(/prefers-color-scheme\s*:\s*dark/);
const lightVars = rootVars(unconditional);
const darkVars = { ...lightVars, ...rootVars(inDark) };

type Triple = [number, number, number];
type Matrix = [Triple, Triple, Triple];

const NORMAL: Matrix = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];
const PROTANOPIA: Matrix = [
  [0.152286, 1.052583, -0.204868],
  [0.114503, 0.786281, 0.099216],
  [-0.003882, -0.048116, 1.051998],
];
const DEUTERANOPIA: Matrix = [
  [0.367322, 0.860646, -0.227968],
  [0.280085, 0.672501, 0.047413],
  [-0.01182, 0.04294, 0.968881],
];
const TRITANOPIA: Matrix = [
  [1.255528, -0.076749, -0.178779],
  [-0.078411, 0.930809, 0.147602],
  [0.004733, 0.691367, 0.3039],
];

/** A #rgb or #rrggbb colour as six lower-case hex digits. */
function hexOf(value: string): string {
  const digits = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim())?.[1];
  if (digits === undefined) throw new Error(`not a hex colour: '${value}'`);
  return (digits.length === 3 ? [...digits].map((d) => d + d).join('') : digits).toLowerCase();
}

/** sRGB channels of a hex colour, each 0 to 1. */
function rgbOf(value: string): Triple {
  const full = hexOf(value);
  const channel = (at: number): number => parseInt(full.slice(at, at + 2), 16) / 255;
  return [channel(0), channel(2), channel(4)];
}

/** WCAG 2 relative luminance. */
function luminance(value: string): number {
  const [r, g, b] = rgbOf(value).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
}

/** Linear sRGB of a hex colour as seen under the vision the matrix simulates, clamped to 0 to 1. */
function seen(value: string, m: Matrix): Triple {
  const toLinear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const [r, g, b] = rgbOf(value);
  const lr = toLinear(r);
  const lg = toLinear(g);
  const lb = toLinear(b);
  const row = ([x, y, z]: Triple): number => Math.min(1, Math.max(0, x * lr + y * lg + z * lb));
  return [row(m[0]), row(m[1]), row(m[2])];
}

/** CIELAB (D65) of a linear sRGB colour. */
function labOf([r, g, b]: Triple): Triple {
  const f = (t: number): number => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116);
  const fx = f((0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047);
  const fy = f(0.2126729 * r + 0.7151522 * g + 0.072175 * b);
  const fz = f((0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

/** CIEDE2000 colour difference (Sharma, Wu and Dalal 2005), kL = kC = kH = 1. */
function ciede2000([l1, a1, b1]: Triple, [l2, a2, b2]: Triple): number {
  const rad = Math.PI / 180;
  const pow25 = 25 ** 7;
  const cBar7 = ((Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2) ** 7;
  const g = 0.5 * (1 - Math.sqrt(cBar7 / (cBar7 + pow25)));
  const a1p = (1 + g) * a1;
  const a2p = (1 + g) * a2;
  const c1p = Math.hypot(a1p, b1);
  const c2p = Math.hypot(a2p, b2);
  const hue = (b: number, a: number): number => (b === 0 && a === 0 ? 0 : (Math.atan2(b, a) / rad + 360) % 360);
  const h1p = hue(b1, a1p);
  const h2p = hue(b2, a2p);
  const achromatic = c1p * c2p === 0;
  const dh = h2p - h1p;
  const dhp = achromatic ? 0 : Math.abs(dh) <= 180 ? dh : dh > 180 ? dh - 360 : dh + 360;
  const dLp = l2 - l1;
  const dCp = c2p - c1p;
  const dHp = 2 * Math.sqrt(c1p * c2p) * Math.sin((dhp * rad) / 2);
  const lBarP = (l1 + l2) / 2;
  const cBarP = (c1p + c2p) / 2;
  const sum = h1p + h2p;
  const hBarP = achromatic ? sum : Math.abs(dh) <= 180 ? sum / 2 : sum < 360 ? (sum + 360) / 2 : (sum - 360) / 2;
  const t =
    1 -
    0.17 * Math.cos((hBarP - 30) * rad) +
    0.24 * Math.cos(2 * hBarP * rad) +
    0.32 * Math.cos((3 * hBarP + 6) * rad) -
    0.2 * Math.cos((4 * hBarP - 63) * rad);
  const dTheta = 30 * Math.exp(-(((hBarP - 275) / 25) ** 2));
  const cBarP7 = cBarP ** 7;
  const rc = 2 * Math.sqrt(cBarP7 / (cBarP7 + pow25));
  const sl = 1 + (0.015 * (lBarP - 50) ** 2) / Math.sqrt(20 + (lBarP - 50) ** 2);
  const sc = 1 + 0.045 * cBarP;
  const sh = 1 + 0.015 * cBarP * t;
  const rt = -Math.sin(2 * dTheta * rad) * rc;
  const l = dLp / sl;
  const c = dCp / sc;
  const h = dHp / sh;
  return Math.sqrt(l * l + c * c + h * h + rt * c * h);
}

function difference(a: string, b: string, m: Matrix): number {
  return ciede2000(labOf(seen(a, m)), labOf(seen(b, m)));
}

/** A custom property's value in the scheme, var() references resolved. */
function colour(vars: Record<string, string>, name: string): string {
  return resolve(vars[name] ?? '', vars);
}

const SERIES = ['s0', 's1', 's2', 's3', 's4', 's5'];
const HEAT = ['heat-0', 'heat-1', 'heat-2', 'heat-3', 'heat-4'];

const SCHEMES: { scheme: string; vars: Record<string, string>; scope: (rule: Rule) => boolean }[] = [
  { scheme: 'light', vars: lightVars, scope: unconditional },
  { scheme: 'dark', vars: darkVars, scope: (rule) => unconditional(rule) || inDark(rule) },
];

const VISIONS: { scheme: string; vars: Record<string, string>; vision: string; matrix: Matrix }[] = [
  { scheme: 'light', vars: lightVars, vision: 'normal', matrix: NORMAL },
  { scheme: 'light', vars: lightVars, vision: 'protanopia', matrix: PROTANOPIA },
  { scheme: 'light', vars: lightVars, vision: 'deuteranopia', matrix: DEUTERANOPIA },
  { scheme: 'light', vars: lightVars, vision: 'tritanopia', matrix: TRITANOPIA },
  { scheme: 'dark', vars: darkVars, vision: 'normal', matrix: NORMAL },
  { scheme: 'dark', vars: darkVars, vision: 'protanopia', matrix: PROTANOPIA },
  { scheme: 'dark', vars: darkVars, vision: 'deuteranopia', matrix: DEUTERANOPIA },
  { scheme: 'dark', vars: darkVars, vision: 'tritanopia', matrix: TRITANOPIA },
];

/** The color the .warn rules in scope give a warning line, the last in file order winning, var() resolved. */
function warnColour(scope: (rule: Rule) => boolean, vars: Record<string, string>): string {
  const own = rules.filter(
    (rule) =>
      scope(rule) &&
      rule.selectors.some((s) => {
        const compound = lastCompound(s);
        return /\.warn(?![\w-])/.test(compound) && !compound.includes(':');
      }),
  );
  const values = declared(own, ['color']);
  return resolve(values[values.length - 1] ?? '', vars);
}

const shellRules = rulesOf(readRepoFile('../ui/shell.css').replace(/\/\*[\s\S]*?\*\//g, ''));

/** The background the shell's rules give an element carrying the class, the last in file order winning, var() resolved in the dark scheme. */
function dotColour(cls: string): string {
  const own = new RegExp(`\\.${cls}(?![\\w-])`);
  const matching = shellRules.filter((rule) =>
    rule.selectors.some((s) => {
      const compound = lastCompound(s);
      return own.test(compound) && !compound.includes(':');
    }),
  );
  const values = declared(matching, ['background']);
  return resolve(values[values.length - 1] ?? '', darkVars);
}

const DARK_VISIONS: { vision: string; matrix: Matrix }[] = [
  { vision: 'normal', matrix: NORMAL },
  { vision: 'protanopia', matrix: PROTANOPIA },
  { vision: 'deuteranopia', matrix: DEUTERANOPIA },
  { vision: 'tritanopia', matrix: TRITANOPIA },
];

describe('series colours under colour-vision deficiency', () => {
  it.each(VISIONS)(
    'keeps every pair of the six series colours at a CIEDE2000 difference of 15 or more under $vision vision in the $scheme scheme',
    ({ vars, matrix }) => {
      const series = SERIES.map((name) => ({ name, value: colour(vars, name) }));
      const pairs = series.flatMap((p, i) =>
        series.slice(i + 1).map((q) => ({ pair: `${p.name} and ${q.name}`, difference: difference(p.value, q.value, matrix) })),
      );

      expect(pairs.filter((p) => p.difference < 15)).toEqual([]);
    },
  );

  it.each(SCHEMES)('keeps each of the six series colours at 3:1 or better against the panel in the $scheme scheme', ({ vars }) => {
    const panel = colour(vars, 'panel');
    const ratios = SERIES.map((name) => ({ name, ratio: contrast(colour(vars, name), panel) }));

    expect(ratios.filter((r) => r.ratio < 3)).toEqual([]);
  });
});

describe('warning colour', () => {
  it.each(SCHEMES)('draws a warning line in neither the cold nor the warm colour in the $scheme scheme', ({ vars, scope }) => {
    const warn = hexOf(warnColour(scope, vars));

    expect([hexOf(colour(vars, 'cold')), hexOf(colour(vars, 'warm'))]).not.toContain(warn);
  });

  it.each(SCHEMES)('draws a warning line in a colour off the heat ramp in the $scheme scheme', ({ vars, scope }) => {
    const warn = hexOf(warnColour(scope, vars));

    expect(HEAT.map((name) => hexOf(colour(vars, name)))).not.toContain(warn);
  });

  it.each(SCHEMES)('keeps a warning line at 4.5:1 or better against the canvas and the panel in the $scheme scheme', ({ vars, scope }) => {
    const warn = warnColour(scope, vars);
    const ratios = ['bg', 'panel'].map((canvas) => ({ canvas, ratio: contrast(warn, colour(vars, canvas)) }));

    expect(ratios.filter((r) => r.ratio < 4.5)).toEqual([]);
  });
});

describe('dark state dots', () => {
  it.each(DARK_VISIONS)(
    'keeps the working and cold state dots at a CIEDE2000 difference of 15 or more under $vision vision in the dark scheme',
    ({ matrix }) => {
      expect(difference(dotColour('shell-dot-working'), dotColour('shell-dot-cold'), matrix)).toBeGreaterThanOrEqual(15);
    },
  );
});

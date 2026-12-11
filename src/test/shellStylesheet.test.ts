import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Histogram } from '../ui/components/Histogram';
import { LineChart } from '../ui/components/LineChart';

// Spec Behaviour 20 and 23 (a rail at 60rem and above, a top strip without the "Live now" group below
// 60rem), Behaviour 24 (the shell's layout rules in a stylesheet separate from the theme's, using only
// the custom properties bg, panel, head, line, fg, muted, accent, warm, cold and space, through class
// names no chart element carries) and the technical constraint of one type scale of at most four sizes
// across every stylesheet. The stylesheets are read as files, as visualPolish.test.ts reads the theme's.

function stylesheet(path: string): string {
  return readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
}

const shellCss = stylesheet('../ui/shell.css');
const themeCss = stylesheet('../ui/styles.css');

function fontSizes(css: string): string[] {
  return [...css.matchAll(/font-size\s*:\s*([^;}]+)/g)].map((m) => (m[1] ?? '').trim()).filter((v) => !['inherit', 'initial', 'unset'].includes(v));
}

/** The conditions of every @media rule. */
function mediaConditions(css: string): string[] {
  return [...css.matchAll(/@media([^{]*)\{/g)].map((m) => (m[1] ?? '').trim());
}

/** The class names the stylesheet's selectors name. */
function selectorClasses(css: string): string[] {
  return [...css.matchAll(/([^{}]+)\{/g)].flatMap((m) => [...(m[1] ?? '').matchAll(/\.(-?[A-Za-z_][\w-]*)/g)].map((c) => c[1] ?? ''));
}

function classNames(markup: string): string[] {
  return [...markup.matchAll(/\sclass="([^"]*)"/g)].flatMap((m) => (m[1] ?? '').split(/\s+/)).filter((c) => c !== '');
}

describe('shell stylesheet', () => {
  it('is a file of its own, apart from the theme stylesheet', () => {
    expect({ rules: /\{/.test(shellCss), sameAsTheme: shellCss === themeCss }).toEqual({ rules: true, sameAsTheme: false });
  });

  // Behaviour 24 lists the ten custom properties the shell may read.
  it('references no custom property beyond bg, panel, head, line, fg, muted, accent, warm, cold and space', () => {
    const allowed = ['bg', 'panel', 'head', 'line', 'fg', 'muted', 'accent', 'warm', 'cold', 'space'];
    const used = [...shellCss.matchAll(/var\(\s*--([A-Za-z0-9_-]+)/g)].map((m) => m[1] ?? '');

    expect(used.filter((name) => !allowed.includes(name))).toEqual([]);
  });

  // Technical constraint: at most four sizes across every stylesheet of the interface.
  // The theme writes its sizes as var(--text), var(--h1) and the like, declared once on the root; the shell
  // may not read those properties (Behaviour 24), so its sizes are literals. Each var() is replaced by its
  // root value before the sizes are counted, so a shell literal equal to a theme size is not a fifth size.
  it('keeps the font sizes of the theme and the shell together to at most four', () => {
    const root = new Map([...themeCss.matchAll(/(--[A-Za-z0-9_-]+)\s*:\s*([^;}]+)/g)].map((m) => [m[1] ?? '', (m[2] ?? '').trim()] as const));
    const resolve = (size: string): string => size.replace(/var\(\s*(--[A-Za-z0-9_-]+)\s*\)/g, (whole, name: string) => root.get(name) ?? whole);
    const sizes = new Set([...fontSizes(themeCss), ...fontSizes(shellCss)].map(resolve));

    expect(sizes.size).toBeLessThanOrEqual(4);
  });

  it('switches layout at 60rem', () => {
    expect(mediaConditions(shellCss).filter((c) => c.includes('60rem')).length).toBeGreaterThan(0);
  });

  // Behaviour 20 and 23: 60rem itself draws the rail, so no query that names 60rem includes it on the strip's side.
  it('puts a viewport of exactly 60rem on the rail side', () => {
    const strip60 = mediaConditions(shellCss).filter((c) => /max-width\s*:\s*60rem|<=\s*60rem|60rem\s*>=/.test(c));

    expect(strip60).toEqual([]);
  });

  // Behaviour 23: the "Live now" group is not shown below 60rem (Ruling 5: observed as a rule that hides).
  it('hides an element with display none', () => {
    expect(shellCss).toMatch(/display\s*:\s*none/);
  });

  // Behaviour 24: no shell selector uses a class name a chart element carries.
  it('selects through no class name a chart element carries', () => {
    const bars = [
      { label: '0-5', nonBusy: { value: 2, tip: 'a' }, busy: { value: 3, tip: 'b' } },
      { label: '5-10', nonBusy: { value: 4, tip: 'c' }, busy: { value: 1, tip: 'd' } },
    ];
    const series = [
      {
        id: 's1',
        label: 'Series one',
        points: [
          { x: 0, y: -1, tip: 'p1' },
          { x: 10, y: 2, tip: 'p2' },
        ],
      },
    ];
    const marks = [{ x: 3, tip: 'm1' }];
    const formatX = (x: number) => `${x} min`;
    const formatY = (y: number) => `${y} usd`;
    const chart = new Set([
      ...classNames(renderToStaticMarkup(createElement(Histogram, { title: 'Gaps', bars }))),
      ...classNames(renderToStaticMarkup(createElement(LineChart, { title: 'Line', series, formatX, formatY, marks, zeroLine: true }))),
    ]);

    expect(selectorClasses(shellCss).filter((c) => chart.has(c))).toEqual([]);
  });
});

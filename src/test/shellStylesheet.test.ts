import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LiveCard } from '../core/live';
import { BreakDots } from '../ui/components/BreakDots';
import { LineChart } from '../ui/components/LineChart';
import type { AxisDot } from '../ui/components/TimeAxis';
import { Shell } from '../ui/Shell';
import { renderSeeded } from './screens';
import { liveResponse, NOW, THREE } from './shellFixtures';

// Spec Behaviour 20 and 23 (a rail at 60rem and above, a top strip without the "Live now" group below
// 60rem), Behaviour 24 (the shell's layout rules in a stylesheet separate from the theme's, using only
// the custom properties bg, panel, head, line, fg, muted, accent, warm, cold and space, through class
// names no chart element carries) and ui-revision Behaviour 3's one type scale of five sizes across
// every stylesheet. The stylesheets are read as files, as visualPolish.test.ts reads the theme's.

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

interface Block {
  prelude: string;
  body: string;
}

/** The top-level blocks of a stylesheet: each prelude with the text between its braces. */
function blocks(css: string): Block[] {
  const out: Block[] = [];
  let depth = 0;
  let start = 0;
  let prelude = '';
  for (let i = 0; i < css.length; i += 1) {
    const ch = css[i];
    if (ch === ';' && depth === 0) {
      start = i + 1;
    } else if (ch === '{') {
      if (depth === 0) {
        prelude = css.slice(start, i).trim();
        start = i + 1;
      }
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        out.push({ prelude, body: css.slice(start, i) });
        start = i + 1;
      }
    }
  }
  return out;
}

/** The display the last of `rules` whose selector targets an element carrying `cls` gives it. */
function lastDisplay(rules: Block[], cls: string): string | undefined {
  const escaped = cls.replace(/[.*+?^$|()[\]{}\\]/g, '\\$&');
  const own = new RegExp('\\.' + escaped + '(?![\\w-])');
  const targets = (prelude: string): boolean =>
    prelude.split(',').some((selector) => {
      const compounds = selector.trim().split(/\s*[>+~]\s*|\s+/);
      return own.test(compounds[compounds.length - 1] ?? '');
    });
  const displays = rules
    .filter((rule) => targets(rule.prelude))
    .flatMap((rule) => [...rule.body.matchAll(/(?:^|[;\s])display\s*:\s*([^;]+)/g)].map((m) => (m[1] ?? '').replace(/!important/, '').trim()));
  return displays[displays.length - 1];
}

afterEach(() => {
  vi.useRealTimers();
});

/** The shell's markup on the Replay route over a live state holding `cards`, the clock pinned. */
function shellMarkup(cards: LiveCard[]): string {
  return renderSeeded([[['live'], liveResponse(cards)]], createElement(Shell, { route: { name: 'replay' } }), NOW);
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

  // ui-revision Behaviour 3: one scale of five sizes (body 1rem, small 0.875rem, h3 1.125rem, h2 1.5rem,
  // h1 2.25rem) across every stylesheet of the interface. The theme writes its sizes as var(--text),
  // var(--h1) and the like, declared once on the root; the shell may not read those properties (Behaviour
  // 24), so its sizes are literals. Each var() is replaced by its root value before the sizes are counted,
  // so a shell literal equal to a theme size is not a sixth size.
  it('keeps the font sizes of the theme and the shell together to the five sizes of the scale', () => {
    const scale = ['0.875rem', '1rem', '1.125rem', '1.5rem', '2.25rem'];
    const root = new Map([...themeCss.matchAll(/(--[A-Za-z0-9_-]+)\s*:\s*([^;}]+)/g)].map((m) => [m[1] ?? '', (m[2] ?? '').trim()] as const));
    const resolve = (size: string): string => size.replace(/var\(\s*(--[A-Za-z0-9_-]+)\s*\)/g, (whole, name: string) => root.get(name) ?? whole);
    const sizes = new Set([...fontSizes(themeCss), ...fontSizes(shellCss)].map(resolve));

    expect({ count: sizes.size <= 5, offScale: [...sizes].filter((v) => !scale.includes(v)) }).toEqual({ count: true, offScale: [] });
  });

  it('switches layout at 60rem', () => {
    expect(mediaConditions(shellCss).filter((c) => c.includes('60rem')).length).toBeGreaterThan(0);
  });

  // Behaviour 20 and 23: 60rem itself draws the rail, so no query that names 60rem includes it on the strip's side.
  it('puts a viewport of exactly 60rem on the rail side', () => {
    const strip60 = mediaConditions(shellCss).filter((c) => /max-width\s*:\s*60rem|<=\s*60rem|60rem\s*>=/.test(c));

    expect(strip60).toEqual([]);
  });

  // Criterion 11 and Behaviour 23: the "Live now" group is not shown below 60rem (Ruling 5: observed as
  // rules, the browser's layout being absent). The group's class is read from the shell's markup: the
  // first element carrying a class that the markup for 3 live sessions has and the markup for none lacks
  // (Failure 34: no group without a live session). A rule outside the 60rem media rule gives that class
  // display none; a rule inside the 60rem media rule gives it another display.
  it('gives the Live now group display none outside the 60rem rule and another display inside it', () => {
    const absent = new Set(classNames(shellMarkup([])));
    const first = [...shellMarkup(THREE).matchAll(/\sclass="([^"]*)"/g)]
      .map((m) => (m[1] ?? '').split(/\s+/).filter((c) => c !== ''))
      .find((list) => list.some((c) => !absent.has(c)));
    const group = (first ?? []).filter((c) => !absent.has(c));
    const top = blocks(shellCss);
    const outside = top.filter((b) => !b.prelude.startsWith('@'));
    const inside = top.filter((b) => b.prelude.startsWith('@media') && b.prelude.includes('60rem')).flatMap((b) => blocks(b.body));
    const tied = group.filter((c) => lastDisplay(outside, c) === 'none' && ![undefined, 'none'].includes(lastDisplay(inside, c)));

    expect({ groupFound: group.length > 0, tied: tied.length > 0 }).toEqual({ groupFound: true, tied: true });
  });

  // Behaviour 24: no shell selector uses a class name a chart element carries.
  it('selects through no class name a chart element carries', () => {
    const dots: AxisDot[] = [
      { key: 'd1', minutes: 3, kind: 'warm', name: 'warm return', tip: 'a' },
      { key: 'd2', minutes: 10, kind: 'cold', name: 'cold return', tip: 'b' },
      { key: 'd3', minutes: 20, kind: 'busy', name: 'busy break', tip: 'c' },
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
      ...classNames(renderToStaticMarkup(createElement(BreakDots, { title: 'Breaks', dots, busyCold: 1 }))),
      ...classNames(renderToStaticMarkup(createElement(LineChart, { title: 'Line', series, formatX, formatY, marks, zeroLine: true }))),
    ]);

    expect(selectorClasses(shellCss).filter((c) => chart.has(c))).toEqual([]);
  });
});

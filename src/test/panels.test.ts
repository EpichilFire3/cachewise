import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Histogram } from '../ui/components/Histogram';
import { LineChart } from '../ui/components/LineChart';
import { anyMedia, bothSheets, liveMarkup, openAncestors, ownRules } from './panelScreens';
import { classesIn, declared, elementOf, elementWithValues, resolve, rootVars, rulesCovering, unconditional, words, type El } from './theme';
import { detailMarkup, sessionsMarkup } from './themeScreens';

// ui-revision Behaviour 1, 2, 7 and 8 (ticket #48). Every screen's content sits in panels (the class
// panel, bundle seam): a panel has the panel background (var(--panel), Ruling R3-3), a hairline border
// (1px, Ruling R3-2) and a rounded corner, and its padding is one value on all four sides in every rule
// that styles a panel, whatever the screen or the media. Spacing comes from one scale defined once: each
// --space custom property is declared once across both stylesheets. A table wider than its panel scrolls
// sideways inside it (the wrapper class scroll, bundle seam). Charts span the content column (width
// 100%, Ruling R3-4). The suite has no browser, so the stylesheets are read as rules and matched against
// rendered markup, as themeControls.test.ts does.

afterEach(() => {
  vi.useRealTimers();
});

const vars = rootVars(unconditional);

const PANEL = elementWithValues('<div class="panel">');
const SCROLL = elementWithValues('<div class="scroll">');

const PADDING = [
  'padding',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'padding-block',
  'padding-inline',
  'padding-block-start',
  'padding-block-end',
  'padding-inline-start',
  'padding-inline-end',
];

/** Words of the declared values, var() resolved through the root rule. */
function resolvedWords(values: string[]): string[] {
  return values.flatMap((v) => words(resolve(v, vars)));
}

/** The first element in the markup carrying the class token chart, the drawing itself and not its wrapper. */
function chartElement(markup: string): El {
  const tags = markup.match(/<[a-zA-Z][\w-]*\b[^>]*>/g) ?? [];
  return tags.map(elementOf).find((e) => e.classes.includes('chart')) ?? elementOf('');
}

describe('panels', () => {
  const screens: { name: string; markup: () => string }[] = [
    { name: 'Live', markup: liveMarkup },
    { name: 'Sessions', markup: sessionsMarkup },
    { name: 'the session detail', markup: detailMarkup },
  ];

  it.each(screens)('puts the content of $name in a panel', ({ markup }) => {
    expect(classesIn(markup())).toContain('panel');
  });
});

describe('panel look', () => {
  it('gives a panel the panel background', () => {
    const fills = declared(ownRules(PANEL, 'panel', unconditional, bothSheets), ['background', 'background-color']).flatMap(words);

    expect({ panel: fills.includes('var(--panel)'), fills }).toMatchObject({ panel: true });
  });

  it('gives a panel a hairline border', () => {
    const borders = declared(ownRules(PANEL, 'panel', unconditional, bothSheets), ['border', 'border-width']).map((v) => words(resolve(v, vars)));

    expect({ hairline: borders.some((w) => w.includes('1px')), borders }).toMatchObject({ hairline: true });
  });

  it('rounds the corners of a panel', () => {
    const radii = declared(ownRules(PANEL, 'panel', unconditional, bothSheets), ['border-radius']).map((v) => resolve(v, vars).trim());

    expect({ rounded: radii.some((v) => v !== '' && !['0', '0px', 'none', 'initial', 'unset'].includes(v)), radii }).toMatchObject({ rounded: true });
  });

  // Behaviour 1: "its padding is equal on all four sides and identical on every screen". Every rule that
  // styles a panel, in any media and in either stylesheet, is read, so a screen-scoped or narrow-screen
  // override counts as a second value.
  it('pads a panel with one value on all four sides in every rule', () => {
    const values = resolvedWords(declared(ownRules(PANEL, 'panel', anyMedia, bothSheets), PADDING));

    expect({
      declared: values.length > 0,
      distinct: [...new Set(values)].length,
      zero: values.some((v) => /^0(px|rem|em)?$/.test(v)),
    }).toEqual({ declared: true, distinct: 1, zero: false });
  });
});

describe('spacing', () => {
  // Behaviour 2: "Spacing comes from one scale defined once."
  it('declares each spacing custom property once', () => {
    const names = bothSheets.flatMap((rule) => rule.decls.map(([prop]) => prop)).filter((prop) => prop.startsWith('--space'));
    const repeated = [...new Set(names)].filter((name) => names.filter((n) => n === name).length > 1);

    expect({ found: names.length > 0, repeated }).toEqual({ found: true, repeated: [] });
  });
});

describe('wide tables', () => {
  // Behaviour 7: "A table wider than its panel scrolls sideways inside the panel."
  it('puts the Sessions table in a scroll wrapper inside a panel', () => {
    const markup = sessionsMarkup();
    const at = /<table\b/.exec(markup)?.index ?? -1;
    const chain = openAncestors(markup, at < 0 ? 0 : at);
    const scrollAt = chain.map((e) => e.classes.includes('scroll')).lastIndexOf(true);
    const panelAt = chain.map((e) => e.classes.includes('panel')).indexOf(true);

    expect({ table: at >= 0, scroll: scrollAt >= 0, inPanel: panelAt >= 0 && panelAt < scrollAt }).toEqual({
      table: true,
      scroll: true,
      inPanel: true,
    });
  });

  it('lets the scroll wrapper scroll sideways', () => {
    const overflow = resolvedWords(declared(ownRules(SCROLL, 'scroll', anyMedia, bothSheets), ['overflow-x', 'overflow', 'overflow-inline']));

    expect({ sideways: overflow.includes('auto') || overflow.includes('scroll'), overflow }).toMatchObject({ sideways: true });
  });
});

describe('charts', () => {
  const series = [
    {
      id: 's1',
      label: 'Series one',
      points: [
        { x: 0, y: 1, tip: 'POINT-A' },
        { x: 10, y: 2, tip: 'POINT-B' },
      ],
    },
  ];
  const bars = [{ label: '0-5', nonBusy: { value: 2, tip: 'NB-TIP' }, busy: { value: 3, tip: 'BZ-TIP' } }];

  const charts: { name: string; markup: () => string }[] = [
    { name: 'histogram', markup: () => renderToStaticMarkup(createElement(Histogram, { title: 'Gaps', bars })) },
    {
      name: 'line chart',
      markup: () =>
        renderToStaticMarkup(createElement(LineChart, { title: 'Line', series, formatX: (x: number) => `${x} min`, formatY: (y: number) => `${y} usd` })),
    },
  ];

  // Behaviour 8: "Charts span the content column."
  it.each(charts)('spans the $name across the content column', ({ markup }) => {
    const widths = declared(rulesCovering(chartElement(markup()), undefined, unconditional, bothSheets), ['width', 'inline-size']).map((v) =>
      resolve(v, vars).trim(),
    );

    expect({ spans: widths.includes('100%'), widths }).toMatchObject({ spans: true });
  });
});

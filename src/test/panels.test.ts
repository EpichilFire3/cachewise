import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { replayHistory } from '../core/replay';
import type { ReplayResponse, SessionsResponse } from '../server/app';
import { useSession } from '../ui/api/history';
import { BreakDots } from '../ui/components/BreakDots';
import { LineChart } from '../ui/components/LineChart';
import type { AxisDot } from '../ui/components/TimeAxis';
import { Replay } from '../ui/screens/Replay';
import { CumulativeChart } from '../ui/screens/ReplayCharts';
import { Shell } from '../ui/Shell';
import { assistant, getJson, humanPrompt, loadFixture, oneSession, removeTempDirs, SEC, T0 } from './jsonl';
import { MIN, PREFIX, PRICES, req, session } from './replayFixtures';
import { renderSeeded } from './screens';
import { NOW } from './shellFixtures';
import { SCREENS, shellScreen } from './shellScreens';
import {
  bothSheets,
  chartElement,
  classesIn,
  compoundCovers,
  declared,
  elementAt,
  elementOf,
  elementWithValues,
  type El,
  firstOpenTag,
  openAncestors,
  ownRules,
  resolve,
  rootVars,
  rulesCovering,
  unconditional,
  words,
} from './theme';
import { detailMarkup, liveMarkup, sessionsMarkup } from './themeScreens';

// ui-revision Behaviour 1, 2, 7, 8 and 35 (ticket #48). Every screen's content sits in panels (the class
// panel, bundle seam): a panel has the panel background (var(--panel), Ruling R3-3), a hairline border
// (1px, Ruling R3-2) and a rounded corner, and its padding is one value on all four sides in every rule
// that styles a panel, whatever the screen or the media. Spacing comes from one scale defined once: each
// --space custom property is declared once across both stylesheets. A table wider than its panel scrolls
// sideways inside it (the wrapper class scroll, bundle seam). Charts span the content column (width
// 100%, Ruling R3-4). The Replay chart's y-axis fits the policies, and the full No caching figure stays in
// the table (Behaviour 8). The suite has no browser, so the stylesheets are read as rules and matched
// against rendered markup, as themeControls.test.ts does.

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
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
    const values = declared(ownRules(PANEL, 'panel', () => true, bothSheets), PADDING).flatMap((v) => words(resolve(v, vars)));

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

// Behaviour 35 (Addendum 1): "A screen's page title heads no single panel and stays above the panels", and
// "The heading gap that behaviour 2 measures is the gap between a panel's title and the panel's first
// content, and it has one value across screens." The Shell is drawn on Live, Sessions, the session detail
// and Not found with every screen's data, on the session detail of an id not in the history, and on
// Sessions with nothing loaded yet.

const UNKNOWN_ID = 'made-up-session-id';

/** The Shell on the session detail of an id not in the history, after the real app has answered it. */
async function unknownSessionShell(): Promise<string> {
  const loaded = await loadFixture(oneSession(humanPrompt(T0), assistant({ id: 'msg_1', at: T0 + SEC })));
  const client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0, retryOnMount: false } } });
  client.setQueryData(['sessions'], await getJson<SessionsResponse>(loaded.app, '/api/sessions'));
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => loaded.app.request(input, init));
  const refetches: (() => Promise<unknown>)[] = [];
  function Probe(): null {
    refetches.push(useSession(UNKNOWN_ID).refetch);
    return null;
  }
  renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(Probe)));
  const refetch = refetches[0];
  if (refetch === undefined) throw new Error('the probe calling useSession did not render');
  await refetch();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  return renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(Shell, { route: { name: 'session', id: UNKNOWN_ID } })));
}

const SHOWN = ['Live', 'Sessions', 'Session detail', 'Not found'];

const titled: { name: string; markup: () => Promise<string> }[] = [
  ...SCREENS.filter((s) => SHOWN.includes(s.name)).map((s) => ({ name: s.name, markup: () => shellScreen(s.route) })),
  { name: 'the unknown-session state', markup: unknownSessionShell },
  { name: 'the Sessions loading state', markup: async () => renderSeeded([], createElement(Shell, { route: { name: 'sessions' } }), NOW) },
];

/** Opening tags carrying the class panel, with where each starts. */
function panelTags(markup: string): { tag: string; index: number }[] {
  return [...markup.matchAll(/<[a-zA-Z][\w-]*\b[^>]*>/g)]
    .filter((m) => elementOf(m[0]).classes.includes('panel'))
    .map((m) => ({ tag: m[0], index: m.index ?? 0 }));
}

/** A selector's compounds, left to right, and the combinator before each compound after the first. */
function compoundsOf(selector: string): { compounds: string[]; combinators: string[] } {
  const compounds: string[] = [];
  const combinators: string[] = [];
  let depth = 0;
  let current = '';
  let pending = '';
  for (const ch of selector.trim()) {
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth--;
    if (depth === 0 && /[\s>+~]/.test(ch)) {
      if (current !== '') {
        compounds.push(current);
        current = '';
        pending = ' ';
      }
      if (/[>+~]/.test(ch)) pending = ch;
      continue;
    }
    if (current === '' && compounds.length > 0) {
      combinators.push(pending === '' ? ' ' : pending);
      pending = '';
    }
    current += ch;
  }
  if (current !== '') compounds.push(current);
  return { compounds, combinators };
}

/** A compound naming the document's root or body, which the rendered markup does not hold. */
const ABOVE_MARKUP = /^(html|body|:root)(?![\w-])/i;

/**
 * Whether the selector selects the last element of the chain, its open ancestors before it, outermost
 * first. Descendant and child combinators are followed; a sibling combinator, or a compound on the
 * document's root or body, is taken as met, so the reading errs toward a rule reaching the panel.
 */
function selects(selector: string, chain: El[]): boolean {
  const { compounds, combinators } = compoundsOf(selector);
  const last = compounds.at(-1);
  const subject = chain.at(-1);
  if (last === undefined || subject === undefined || !compoundCovers(last, subject)) return false;
  const from = (k: number, at: number): boolean => {
    if (k === 0) return true;
    const compound = compounds[k - 1] ?? '';
    const combinator = combinators[k - 1] ?? ' ';
    if (combinator === '+' || combinator === '~' || ABOVE_MARKUP.test(compound)) return true;
    if (combinator === '>') {
      const parent = chain[at - 1];
      return parent !== undefined && compoundCovers(compound, parent) && from(k - 1, at - 1);
    }
    for (let p = at - 1; p >= 0; p--) {
      const ancestor = chain[p];
      if (ancestor !== undefined && compoundCovers(compound, ancestor) && from(k - 1, p)) return true;
    }
    return false;
  };
  return from(compounds.length - 1, chain.length - 1);
}

const GAP = ['gap', 'row-gap', 'grid-gap', 'grid-row-gap'];

describe('page title and panel gap', () => {
  it.each(titled)('puts the page title of $name above its panels and inside none of them', async ({ markup }) => {
    const page = await markup();
    const title = /<h1\b/.exec(page)?.index ?? -1;
    const firstPanel = panelTags(page)[0]?.index ?? -1;

    expect({
      title: title >= 0,
      outsidePanels: title >= 0 && !openAncestors(page, title).some((e) => e.classes.includes('panel')),
      abovePanels: firstPanel < 0 || (title >= 0 && title < firstPanel),
    }).toEqual({ title: true, outsidePanels: true, abovePanels: true });
  });

  // The main column is the element the Shell renders for the screen, <main id="main"> (bundle, round 4); a
  // screen column is the section Column renders inside it. A panel's parent is never the main column, so no
  // lone panel sits straight in it.
  it.each(titled)('keeps every panel of $name from sitting straight in the main column', async ({ markup }) => {
    const page = await markup();
    const isMain = (e: El | undefined): boolean => e !== undefined && e.tag === 'main' && e.values?.id === 'main';
    const mainAt = [...page.matchAll(/<main\b[^>]*>/g)].filter((m) => isMain(elementWithValues(m[0]))).length;
    const straight = panelTags(page)
      .filter((p) => isMain(openAncestors(page, p.index, elementWithValues).at(-1)))
      .map((p) => p.tag);

    expect({ main: mainAt === 1, straight }).toEqual({ main: true, straight: [] });
  });

  // Every rule of either stylesheet, in any media, whose selector selects a panel as the Shell renders it
  // on these screens and states (a rule on the main column's section children included), and that sets a
  // row gap, gives the same value.
  it("gives the gap between a panel's title and its first content one value in every rule that reaches a panel", async () => {
    const pages: string[] = [];
    for (const state of titled) {
      vi.useRealTimers();
      pages.push(await state.markup());
    }
    const chains = pages.flatMap((page) => panelTags(page).map((p) => [...openAncestors(page, p.index, elementWithValues), elementWithValues(p.tag)]));
    const reaching = bothSheets.filter((rule) => rule.selectors.some((s) => chains.some((chain) => selects(s, chain))));
    const values = reaching.flatMap((rule) => rule.decls.filter(([prop]) => GAP.includes(prop)).map(([, v]) => words(resolve(v, vars))[0] ?? ''));

    expect({ panels: chains.length > 0, declared: values.length > 0, distinct: [...new Set(values)].length, values }).toMatchObject({
      panels: true,
      declared: true,
      distinct: 1,
    });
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
    const overflow = declared(ownRules(SCROLL, 'scroll', () => true, bothSheets), ['overflow-x', 'overflow', 'overflow-inline']).flatMap((v) =>
      words(resolve(v, vars)),
    );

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
  const dots: AxisDot[] = [
    { key: 'd1', minutes: 10, kind: 'cold', name: 'cold return', tip: 'COLD-TIP' },
    { key: 'd2', minutes: 20, kind: 'busy', name: 'busy break', tip: 'BUSY-TIP' },
  ];

  /** The outermost svg that holds a mark, its attribute values read: the legend's own shapes hold none. */
  function drawingOf(markup: string): El {
    const at = [...markup.matchAll(/<svg\b/g)].map((m) => m.index ?? 0).find((start) => elementAt(markup, start).includes('data-tip='));
    return elementWithValues(at === undefined ? '' : firstOpenTag(markup.slice(at)));
  }

  const charts: { name: string; el: () => El }[] = [
    { name: 'break dots', el: () => drawingOf(renderToStaticMarkup(createElement(BreakDots, { title: 'Breaks', dots, busyCold: 0 }))) },
    {
      name: 'line chart',
      el: () =>
        chartElement(
          renderToStaticMarkup(createElement(LineChart, { title: 'Line', series, formatX: (x: number) => `${x} min`, formatY: (y: number) => `${y} usd` })),
        ),
    },
  ];

  // Behaviour 8: "Charts span the content column." Spec e4 Behaviour 35: the new charts "fit their panel at any
  // width", by a rule or by the drawing's own width.
  it.each(charts)('spans the $name across the content column', ({ el }) => {
    const chart = el();
    const ruled = declared(rulesCovering(chart, undefined, unconditional, bothSheets), ['width', 'inline-size']).map((v) => resolve(v, vars).trim());
    const widths = [...ruled, ...(chart.values?.width === undefined ? [] : [chart.values.width])];

    expect({ spans: widths.includes('100%'), widths }).toMatchObject({ spans: true });
  });
});

/** The texts the SVG writes: each text element's content, hover titles and nested tags removed. */
function svgTexts(markup: string): string[] {
  return [...markup.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/g)].map((m) =>
    (m[1] ?? '')
      .replace(/<title\b[\s\S]*?<\/title>/g, '')
      .replace(/<[^>]*>/g, '')
      .trim(),
  );
}

/** Half a cent and a little: a figure shown to the cent, or to more places, reads as the same figure. */
const CENT_HALF = 0.0051;

/** Dollar figures in text, commas dropped. */
function dollarsIn(text: string): number[] {
  return [...text.matchAll(/\$\s?(\d[\d,]*(?:\.\d+)?)/g)].map((m) => Number((m[1] ?? '').replaceAll(',', '')));
}

// Behaviour 8: "The Replay chart's y-axis fits the policies being compared" and the No caching figure "stays
// in the table". Ticket #71 Behaviour 8 and 22: no chart draws no caching, and the cumulative chart draws each
// policy's cumulative cost less actual's, with actual as the zero line.
describe('Replay cumulative chart', () => {
  /** One 1-hour write of PREFIX tokens, then thirty reads of them a minute apart: every policy stays warm, so No caching pays the full price thirty-one times. */
  function warmReplay(): ReturnType<typeof replayHistory> {
    const lines = [req('msg_0', T0, { write1h: PREFIX }), ...Array.from({ length: 30 }, (_, k) => req(`msg_${k + 1}`, T0 + (k + 1) * MIN, { read: PREFIX }))];
    return replayHistory([session(lines)], PRICES);
  }

  // The first write costs 0.2 for actual and 0.125 for all 5-minute; the thirty reads cost both the same. So the
  // line furthest from actual is 0.075 from it, and the running totals (0.5) and No caching (3.10) are far outside.
  it("fits the y axis to the policies' differences from actual", () => {
    const furthest = 0.075;
    const ticks = svgTexts(renderToStaticMarkup(createElement(CumulativeChart, { replay: warmReplay() })))
      .filter((t) => /^-?\$\s?\d[\d,]*(?:\.\d+)?$/.test(t))
      .flatMap(dollarsIn);
    const top = Math.max(...ticks);

    expect({ ticks: ticks.length > 0, fitsPolicies: top >= furthest / 2 && top <= furthest * 2, top }).toMatchObject({ ticks: true, fitsPolicies: true });
  });

  it('keeps the full No caching figure in a table of the Replay screen', () => {
    const result = warmReplay();
    const noCaching = result.noCaching.total.point;
    const response: ReplayResponse = { logDir: '/logs', found: true, replay: result, hook: { gaps: 0, unpricedGaps: 0, rows: [], inputs: { prices: {}, days: 1 } } };
    const markup = renderSeeded([[['replay'], response]], createElement(Replay), NOW);
    const tables = [...markup.matchAll(/<table\b/g)].map((m) => elementAt(markup, m.index ?? 0).replace(/<[^>]*>/g, ''));

    expect({
      tables: tables.length > 0,
      full: tables.some((t) => dollarsIn(t).some((v) => Math.abs(v - noCaching) <= CENT_HALF)),
      noCaching,
    }).toMatchObject({ tables: true, full: true });
  });
});

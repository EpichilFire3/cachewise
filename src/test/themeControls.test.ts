import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildLiveCards } from '../core/live';
import { NO_MONEY } from '../core/pricing';
import { NO_INPUTS } from '../core/sessions';
import type { SessionsResponse } from '../server/app';
import { Histogram } from '../ui/components/Histogram';
import { LineChart } from '../ui/components/LineChart';
import { LiveCard } from '../ui/components/LiveCard';
import { Sessions } from '../ui/screens/Sessions';
import { SEC } from './jsonl';
import { ctxAt, NO_ADVICE, SESSION_ID, textOf } from './liveFixtures';
import { MIN } from './replayFixtures';
import { NO_REWRITES } from './rewriteTotalsFixtures';
import { renderSeeded } from './screens';
import { buttonsIn, compoundCovers, declared, elementOf, firstOpenTag, lastCompound, rules, rulesCovering, words, type El } from './theme';
import { buttonInCell, buttonWith, detailMarkup, NOW, sessionsMarkup, view } from './themeScreens';

// Spec Behaviour 6, 8 and 9. Every link, button, input and hover target shows a 2px outline in the
// accent colour on keyboard focus (:focus-visible, var(--accent), Ruling 5). The action buttons are
// filled with fg and lettered in panel (Back to Sessions is a link, ui-revision Behaviour 10); the session names in the Sessions table and its sorting column
// headers take no fill (Ruling 6, observed on the buttons as drawn). Cards, tables, charts and empty
// states have a 1px border in the line colour, and nothing has a shadow (Ruling 7). Charts take their
// colours from the stylesheet, so their markup carries no colour literal. Elements are found in the
// rendered markup and matched against the theme's rules by tag, class and attribute.

afterEach(() => {
  vi.useRealTimers();
});

function zeroSessionsMarkup(): string {
  const empty: SessionsResponse = { logDir: '/logs', found: true, sessions: [], totals: { cost: NO_MONEY, unpriced: view.unpriced, inputs: NO_INPUTS, rewrites: NO_REWRITES } };
  return renderSeeded([[['sessions'], empty]], createElement(Sessions, { onOpen: () => undefined }), NOW);
}

/** A waiting card with a notify due in 3:40, which shows the Cancel notify button. */
function cardMarkup(): string {
  const [card] = buildLiveCards([view], { [SESSION_ID]: NOW - MIN }, ctxAt(NOW, NO_ADVICE, { [SESSION_ID]: NOW + 3 * MIN + 40 * SEC }));
  if (card === undefined) throw new Error('the fixture session is not live');
  return renderSeeded([], createElement(LiveCard, { card }), NOW);
}

const BARS = [{ label: '0-5', nonBusy: { value: 2, tip: 'NB-TIP' }, busy: { value: 3, tip: 'BZ-TIP' } }];
const SERIES = [
  {
    id: 's1',
    label: 'Series one',
    points: [
      { x: 0, y: 1, tip: 'POINT-A' },
      { x: 10, y: 2, tip: 'POINT-B' },
    ],
  },
];

function histogramMarkup(): string {
  return renderToStaticMarkup(createElement(Histogram, { title: 'Gaps', bars: BARS }));
}

function lineChartMarkup(): string {
  return renderToStaticMarkup(
    createElement(LineChart, { title: 'Line', series: SERIES, formatX: (x: number) => `${x} min`, formatY: (y: number) => `${y} usd` }),
  );
}

/** The first element in the markup carrying the class token chart, the drawing itself and not its wrapper. */
function chartElement(markup: string): El {
  const tags = markup.match(/<[a-zA-Z][\w-]*\b[^>]*>/g) ?? [];
  return tags.map(elementOf).find((e) => e.classes.includes('chart')) ?? elementOf('');
}

/** The innermost element holding the text: the last opening tag before it. */
function elementHolding(markup: string, text: string): El {
  const before = markup.slice(0, markup.indexOf(text));
  return elementOf([...before.matchAll(/<[a-zA-Z][\w-]*\b[^>]*>/g)].at(-1)?.[0] ?? '');
}

function focusOutline(el: El): { width: string | null; color: string | null } {
  const focused = rules.filter(
    (rule) =>
      rule.media === null &&
      rule.selectors.some((s) => {
        const compound = lastCompound(s);
        return compound.includes(':focus-visible') && compoundCovers(compound, el);
      }),
  );
  const outline = { width: null as string | null, color: null as string | null };
  for (const [prop, value] of focused.flatMap((rule) => rule.decls)) {
    if (prop === 'outline') {
      outline.width = words(value).find((w) => /^\d*\.?\d+(px|rem|em)$/.test(w)) ?? outline.width;
      outline.color = words(value).find((w) => /^(var\(|#|rgb|hsl)/.test(w)) ?? outline.color;
    }
    if (prop === 'outline-width') outline.width = value.toLowerCase();
    if (prop === 'outline-color') outline.color = value.toLowerCase();
  }
  return outline;
}

describe('focus', () => {
  const targets: { name: string; el: () => El }[] = [
    { name: 'link', el: () => ({ tag: 'a', classes: [], attrs: ['href'] }) },
    { name: 'button', el: () => ({ tag: 'button', classes: [], attrs: ['type'] }) },
    { name: 'input', el: () => ({ tag: 'input', classes: [], attrs: ['type'] }) },
  ];

  it.each(targets)('outlines a $name in 2px accent on keyboard focus', ({ el }) => {
    expect(focusOutline(el())).toEqual({ width: '2px', color: 'var(--accent)' });
  });
});

describe('buttons', () => {
  const actions: { name: string; el: () => El }[] = [{ name: 'Cancel notify', el: () => buttonWith(cardMarkup(), 'cancel') }];

  it.each(actions)('fills the $name button with fg and letters it in panel', ({ el }) => {
    const covering = rulesCovering(el());
    const fills = declared(covering, ['background', 'background-color']).flatMap(words);
    const letters = declared(covering, ['color']);

    expect({ fill: fills.includes('var(--fg)'), letter: letters.includes('var(--panel)') }).toEqual({ fill: true, letter: true });
  });

  // ui-revision Behaviour 10: Back to Sessions is a link, so no button on the session detail reads it.
  it('draws Back to Sessions as a link, not a button', () => {
    const markup = detailMarkup();
    const buttons = buttonsIn(markup).filter((b) => textOf(b.inner).includes('back to sessions'));
    const links = [...markup.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/g)].filter(
      (m) => textOf(m[1] ?? '').includes('back to sessions') && elementOf(firstOpenTag(m[0])).attrs.includes('href'),
    );

    expect({ buttons: buttons.length, links: links.length > 0 }).toEqual({ buttons: 0, links: true });
  });

  const plain: { name: string; el: () => El }[] = [
    { name: 'session name', el: () => buttonInCell(sessionsMarkup(), 'td') },
    { name: 'sorting column header', el: () => buttonInCell(sessionsMarkup(), 'th') },
  ];

  it.each(plain)('leaves the $name button unfilled', ({ el }) => {
    const fills = declared(rulesCovering(el()), ['background', 'background-color']);

    expect({ unfilled: fills.some((v) => ['none', 'transparent', 'unset', 'initial'].includes(v)), fills }).toMatchObject({ unfilled: true });
  });
});

describe('panels', () => {
  const panels: { name: string; el: () => El }[] = [
    { name: 'live card', el: () => elementOf(firstOpenTag(cardMarkup())) },
    { name: 'Sessions table', el: () => elementOf(/<table\b[^>]*>/.exec(sessionsMarkup())?.[0] ?? '') },
    { name: 'histogram chart', el: () => chartElement(histogramMarkup()) },
    { name: 'empty state', el: () => elementHolding(zeroSessionsMarkup(), 'No sessions in the log folder yet.') },
  ];

  it.each(panels)('gives the $name a 1px border in the line colour', ({ el }) => {
    const borders = declared(rulesCovering(el()), ['border']).map(words);

    expect({ lined: borders.some((w) => w.includes('1px') && w.includes('var(--line)')), borders }).toMatchObject({ lined: true });
  });

  it('declares no shadow', () => {
    expect(declared(rules, ['box-shadow']).filter((v) => v !== 'none')).toEqual([]);
  });
});

describe('charts', () => {
  const charts: { name: string; markup: () => string }[] = [
    { name: 'histogram', markup: histogramMarkup },
    { name: 'line chart', markup: lineChartMarkup },
  ];

  it.each(charts)('writes no colour literal into the $name markup', ({ markup }) => {
    expect(markup().match(/\s(fill|stroke|stop-color|color)="#[0-9a-fA-F]+"/g) ?? []).toEqual([]);
  });
});

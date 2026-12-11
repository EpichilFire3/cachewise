import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildLiveCards } from '../core/live';
import type { Money } from '../core/pricing';
import { NO_INPUTS } from '../core/sessions';
import type { SessionDetailResponse, SessionsResponse } from '../server/app';
import { Histogram } from '../ui/components/Histogram';
import { LineChart } from '../ui/components/LineChart';
import { LiveCard } from '../ui/components/LiveCard';
import { Tip } from '../ui/components/Tip';
import { SessionDetail } from '../ui/screens/SessionDetail';
import { Sessions } from '../ui/screens/Sessions';
import { humanPrompt, SEC, T0 } from './jsonl';
import { ctxAt, liveReq, liveSession, NO_ADVICE, SESSION_ID, textOf, WAKE_1H } from './liveFixtures';
import { MIN } from './replayFixtures';
import { renderSeeded } from './screens';
import {
  buttonsIn,
  compoundCovers,
  declared,
  elementOf,
  firstOpenTag,
  lastCompound,
  rules,
  rulesCovering,
  words,
  type El,
} from './theme';

// Spec Behaviour 6, 8 and 9. Every link, button, input and hover target shows a 2px outline in the
// accent colour on keyboard focus (:focus-visible, var(--accent), Ruling 5). The action buttons are
// filled with fg and lettered in panel; the session names in the Sessions table and its sorting column
// headers take no fill (Ruling 6, observed on the buttons as drawn). Cards, tables, charts and empty
// states have a 1px border in the line colour, and nothing has a shadow (Ruling 7). Charts take their
// colours from the stylesheet, so their markup carries no colour literal. Elements are found in the
// rendered markup and matched against the theme's rules by tag, class and attribute.

afterEach(() => {
  vi.useRealTimers();
});

const NOW = T0 + 2 * MIN;

const view = liveSession([humanPrompt(T0 - SEC), liveReq('msg_1', T0, WAKE_1H, 'end_turn')]);

function sessionsResponse(): SessionsResponse {
  return {
    logDir: '/logs',
    found: true,
    sessions: [
      {
        id: view.id,
        project: view.project,
        title: null,
        startTs: view.startTs,
        requestCount: view.requestCount,
        subagentCount: 0,
        cost: view.cost,
        unpriced: view.unpriced,
        ownCost: view.cost,
        checkedDates: ['2026-11-30'],
        inputs: NO_INPUTS,
      },
    ],
    totals: { cost: view.cost, unpriced: view.unpriced, inputs: NO_INPUTS },
  };
}

const ZERO: Money = { point: 0, low: 0, high: 0 };

function sessionsMarkup(): string {
  return renderSeeded([[['sessions'], sessionsResponse()]], createElement(Sessions, { onOpen: () => undefined }), NOW);
}

function zeroSessionsMarkup(): string {
  const empty: SessionsResponse = { logDir: '/logs', found: true, sessions: [], totals: { cost: ZERO, unpriced: view.unpriced, inputs: NO_INPUTS } };
  return renderSeeded([[['sessions'], empty]], createElement(Sessions, { onOpen: () => undefined }), NOW);
}

function detailMarkup(): string {
  const detail: SessionDetailResponse = { ...view, notifies: [] };
  return renderSeeded(
    [
      [['sessions'], sessionsResponse()],
      [['sessions', SESSION_ID], detail],
    ],
    createElement(SessionDetail, { id: SESSION_ID, onBack: () => undefined }),
    NOW,
  );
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

/** The opening tag of the first button whose text contains the phrase. */
function buttonWith(markup: string, phrase: string): El {
  return elementOf(buttonsIn(markup).find((b) => textOf(b.inner).includes(phrase))?.tag ?? '');
}

/** The opening tag of the first button inside a cell of the given kind (td or th). */
function buttonInCell(markup: string, cell: 'td' | 'th'): El {
  const inCell = buttonsIn(markup).find((b) => [...markup.slice(0, b.index).matchAll(/<(td|th)[\s>]/g)].at(-1)?.[1] === cell);
  return elementOf(inCell?.tag ?? '');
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
    { name: 'hover target', el: () => elementOf(firstOpenTag(renderToStaticMarkup(createElement(Tip, { tip: 'TIP', children: 'x' })))) },
  ];

  it.each(targets)('outlines a $name in 2px accent on keyboard focus', ({ el }) => {
    expect(focusOutline(el())).toEqual({ width: '2px', color: 'var(--accent)' });
  });
});

describe('buttons', () => {
  const actions: { name: string; el: () => El }[] = [
    { name: 'Cancel notify', el: () => buttonWith(cardMarkup(), 'cancel') },
    { name: 'Back to Sessions', el: () => buttonWith(detailMarkup(), 'back') },
  ];

  it.each(actions)('fills the $name button with fg and letters it in panel', ({ el }) => {
    const covering = rulesCovering(el());
    const fills = declared(covering, ['background', 'background-color']).flatMap(words);
    const letters = declared(covering, ['color']);

    expect({ fill: fills.includes('var(--fg)'), letter: letters.includes('var(--panel)') }).toEqual({ fill: true, letter: true });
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

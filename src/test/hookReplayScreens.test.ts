import { createElement, type ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { replayHook, type HookReplay as Hook, type HookRow } from '../core/hook';
import type { Money } from '../core/pricing';
import { replayHistory } from '../core/replay';
import type { ReplayResponse, SettingsResponse } from '../server/app';
import { HookLine, HookReplay } from '../ui/screens/HookReplay';
import { Replay } from '../ui/screens/Replay';
import { Shell } from '../ui/Shell';
import { beyondFigure, inMode, workingsIn } from './chartTipsRig';
import { restoreStorage } from './displayModeRig';
import { getJson, loadFixture, removeTempDirs } from './jsonl';
import { textOf } from './liveFixtures';
import { chartsOf, MIN, nonBusyGaps, PRICES, workingSession } from './replayFixtures';
import { renderSeeded, withoutPopovers } from './screens';
import { liveResponse, NOW } from './shellFixtures';
import { said } from './statementText';

// Spec Behaviour 9 and 10, Failure 38 and 39: the notify-before-cold table of the Replay screen and the help line
// Settings shows under the lead time. The figures of M = 10 are those of the Behaviour 10 example.

afterEach(async () => {
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

const point = (value: number): Money => ({ point: value, low: value, high: value });

/** 72 in the ceiling, 38 back in time and 13 never resumed make the 123 notifies. */
const TEN: HookRow = {
  minutes: 10,
  current: true,
  notifies: 123,
  perDay: 6,
  nearMisses: { count: 41, money: point(17.75), tokens: 2_300_000, pricedTokens: 2_300_000 },
  ceiling: { count: 72, money: point(45.93), tokens: 5_100_000, pricedTokens: 5_100_000 },
  backInTime: 38,
  neverResumed: 13,
};

/** 65 in the ceiling, 77 back in time and 14 never resumed make the 156 notifies. */
const TWENTY: HookRow = {
  minutes: 20,
  current: false,
  notifies: 156,
  perDay: 7.6,
  nearMisses: { count: 34, money: point(15.25), tokens: 1_900_000, pricedTokens: 1_900_000 },
  ceiling: { count: 65, money: point(43.21), tokens: 4_700_000, pricedTokens: 4_700_000 },
  backInTime: 77,
  neverResumed: 14,
};

/** TEN with no price for any near miss: the ceiling's money is on its 31 later returns alone, 2,800,000 of its 5,100,000 tokens. */
const UNPRICED_NEAR_MISSES: HookRow = {
  ...TEN,
  nearMisses: { count: 41, money: point(0), tokens: 2_300_000, pricedTokens: 0 },
  ceiling: { count: 72, money: point(28.18), tokens: 5_100_000, pricedTokens: 2_800_000 },
};

function hookAt(current: number, unpricedGaps = 0): Hook {
  return {
    gaps: 200,
    unpricedGaps,
    rows: [TEN, TWENTY].map((row) => ({ ...row, current: row.minutes === current })),
    inputs: { prices: {}, days: 1 },
  };
}

/** The hook replay of a history with one session that never ended its turn. */
const noGaps = (): Hook => replayHook([workingSession([MIN])], 10, NOW);

const render = (screen: ReactElement): string => renderSeeded([], screen, NOW);

function tableOf(markup: string): string {
  const table = /<table\b[\s\S]*?<\/table>/.exec(markup)?.[0];
  if (table === undefined) throw new Error('the section has no table');
  return table;
}

/** The table's rows that hold data cells, in document order: one per HookRow. */
function dataRows(markup: string): string[] {
  return [...tableOf(markup).matchAll(/<tr\b[\s\S]*?<\/tr>/g)].map((m) => m[0]).filter((row) => row.includes('<td'));
}

// Spec ui-declutter-and-cache-actions Behaviour 65: "About <n> alerts a day. Saves at most <T> tokens (<estimate>)." The
// most the hook could have saved is its near misses. Whether <n> keeps a decimal is not said, so 6 and 6.0 both pass.
const EXAMPLE = /about 6(?:\.0)? alerts a day\. saves at most 2\.3m tokens \(~\$18\)\./;

describe('HookReplay', () => {
  it('draws one row per M', () => {
    expect(dataRows(render(createElement(HookReplay, { hook: hookAt(10) })))).toHaveLength(2);
  });

  it('names every column', () => {
    const table = textOf(tableOf(render(createElement(HookReplay, { hook: hookAt(10) }))));

    expect(['notifies', 'day', 'near miss', 'ceiling', 'back in time', 'never resumed'].filter((column) => !table.includes(column))).toEqual([]);
  });

  it('puts near misses before the ceiling', () => {
    const table = textOf(tableOf(render(createElement(HookReplay, { hook: hookAt(10) }))));

    expect(table.indexOf('near miss')).toBeLessThan(table.indexOf('ceiling'));
  });

  it("shows an M's counts and its money beside its tokens", () => {
    const row = textOf(withoutPopovers(dataRows(render(createElement(HookReplay, { hook: hookAt(10) })))[0] ?? ''));

    const figures = [/\b10\b/, /\b123\b/, /\b6(\.0)?\b/, /\b41\b/, /\$18(?![\d.])/, /2\.3m\b/, /\b72\b/, /\$46(?![\d.])/, /5\.1m\b/, /\b38\b/, /\b13\b/];
    expect(figures.filter((figure) => !figure.test(row)).map(String)).toEqual([]);
  });

  it('marks the row of the current M alone', () => {
    const atTen = dataRows(render(createElement(HookReplay, { hook: hookAt(10) })));

    const atTwenty = dataRows(render(createElement(HookReplay, { hook: hookAt(20) })));

    expect({ ten: atTen[0] === atTwenty[0], twenty: atTen[1] === atTwenty[1] }).toEqual({ ten: false, twenty: false });
  });

  it('labels the figures as the most the hook could have saved', () => {
    expect(render(createElement(HookReplay, { hook: hookAt(10) })).toLowerCase()).toContain('could have saved');
  });

  it('says how many gaps have no price', () => {
    const text = textOf(render(createElement(HookReplay, { hook: hookAt(10, 29) })));

    expect({ count: /\b29\b/.test(text), noPrice: text.includes('no price') }).toEqual({ count: true, noPrice: true });
  });
});

// Failure 40: "Counts of one read in the singular: "1 break", "1 session", "1 notification"." A count of one is never
// followed by a plural noun, in the line that says how many gaps have no price or in the tip of a count.
describe('a count of one', () => {
  const PLURAL_ONE = /(?<![\d.,$])1 (?:gaps|breaks|sessions|notifications|returns|requests|models|near misses)\b/;
  const LONE_ONE = /(?<![\d.,$])1(?![\d,]|\.\d)/;

  /** A row whose every count is one: 1 notification, 1 near miss, 1 in the ceiling. */
  const ONES: HookRow = {
    ...TEN,
    notifies: 3,
    perDay: 1,
    nearMisses: { count: 1, money: point(0.5), tokens: 50_000, pricedTokens: 50_000 },
    ceiling: { count: 1, money: point(0.5), tokens: 50_000, pricedTokens: 50_000 },
    backInTime: 1,
    neverResumed: 1,
  };

  it('reads one gap with no price in the singular on the notify screen', () => {
    const markup = render(createElement(HookReplay, { hook: hookAt(10, 1) }));

    const text = textOf(markup);
    const line = textOf(withoutPopovers(markup)).split(/(?<=[.?!])\s+/).find((sentence) => sentence.includes('no price')) ?? '';
    expect({ line: LONE_ONE.test(line), plural: PLURAL_ONE.exec(text)?.[0] }).toEqual({ line: true, plural: undefined });
  });

  // Ticket #93 Behaviour 6: a tooltip holds the exact tokens and the range, so a count of one is read in its cell alone.
  it('reads a count of one in the singular in the cells of the table, and in no tooltip', async () => {
    const hook: Hook = { ...hookAt(10), rows: [ONES] };
    const build = async (): Promise<ReactElement> => createElement((await import('../ui/screens/HookReplay')).HookReplay, { hook });

    const found = await inMode('regular', build, async (page) => ({ text: dataRows(withoutPopovers(page.markup())).map(textOf).join('\n'), beyond: beyondFigure(await workingsIn(page.root)) }));

    expect({ one: LONE_ONE.test(found.text), plural: PLURAL_ONE.exec(found.text)?.[0], beyond: found.beyond }).toEqual({ one: true, plural: undefined, beyond: [] });
  });
});

describe('HookLine', () => {
  const rows: { current: number; line: RegExp }[] = [
    { current: 10, line: EXAMPLE },
    { current: 20, line: /about (?:7\.6|8) alerts a day\. saves at most 1\.9m tokens \(~\$15\)\./ },
  ];

  it.each(rows)('reads the row of the current M, $current', ({ current, line }) => {
    expect(said(render(createElement(HookLine, { hook: hookAt(current) })))).toMatch(line);
  });

  // Ticket #93 Failure 4: "A model with no price shows "no price" and no dollar figure"; Behaviour 8: Settings never says "at API prices".
  it('says no price and no dollar figure for near misses with none', () => {
    const line = said(render(createElement(HookLine, { hook: { ...hookAt(10, 41), rows: [UNPRICED_NEAR_MISSES] } })));

    expect(line).toMatch(/about 6(?:\.0)? alerts a day\. saves at most 2\.3m tokens \(no price\b[^)$]*\)/);
    expect({ dollars: line.split('$').length - 1, mentions: line.split('at api prices').length - 1 }).toEqual({ dollars: 0, mentions: 0 });
  });
});

// Failure 39: "there are no away gaps to replay", no table and no zeros.
describe('no away gap', () => {
  it('is said by the hook replay section with no table and no zeros', () => {
    const markup = render(createElement(HookReplay, { hook: noGaps() }));

    const text = textOf(markup);
    expect({ said: text.includes('no away gaps to replay'), table: markup.includes('<table'), zero: /\b0\b/.test(text) }).toEqual({
      said: true,
      table: false,
      zero: false,
    });
  });

  // Spec ui-declutter-and-cache-actions Behaviour 1: Settings' text holds no "away gap". What the help line says instead is not stated.
  it('is not named by the Settings line, which has no table and no zeros', () => {
    const markup = render(createElement(HookLine, { hook: noGaps() }));

    const text = textOf(markup);
    expect({ awayGap: text.includes('away gap'), table: markup.includes('<table'), zero: /\b0\b/.test(text) }).toEqual({ awayGap: false, table: false, zero: false });
  });
});

describe('Replay screen', () => {
  // Ticket #71 Behaviour 22 to 24. Forty away gaps, so the next-ping chart is drawn.
  it('puts the hook replay before the two secondary charts', () => {
    const hook = hookAt(10);
    const replay = { ...replayHistory([workingSession([MIN])], PRICES), charts: chartsOf(nonBusyGaps()).charts };
    const response: ReplayResponse = { logDir: '/logs', found: true, replay, hook };
    const section = textOf(render(createElement(HookReplay, { hook }))).trim();

    const text = textOf(renderSeeded([[['replay'], response]], createElement(Replay), NOW)).trim();

    const at = [section, 'when did the difference build up?', 'how long were pings worth sending?'].map((part) => text.indexOf(part));
    expect({ figures: section.includes('+$18'), shown:at.every((index) => index >= 0), order: at }).toEqual({
      figures: true,
      shown: true,
      order: [...at].sort((a, b) => a - b),
    });
  });
});

describe('Settings hook line', () => {
  const rows: { state: string; notifyOn: boolean }[] = [
    { state: 'on', notifyOn: true },
    { state: 'off', notifyOn: false },
  ];

  it.each(rows)('is shown with the hook $state', async ({ notifyOn }) => {
    const loaded = await loadFixture({});
    const settings: SettingsResponse = { ...(await getJson<SettingsResponse>(loaded.app, '/api/settings')), hook: hookAt(10) };
    const live = liveResponse([]);

    const markup = renderSeeded(
      [
        [['settings'], settings],
        [['live'], { ...live, settings: { ...live.settings, notifyOn } }],
      ],
      createElement(Shell, { route: { name: 'settings' } }),
      NOW,
    );

    expect(said(markup)).toMatch(EXAMPLE);
  });
});

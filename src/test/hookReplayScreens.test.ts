import { createElement, type ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { replayHook, type HookReplay as Hook, type HookRow } from '../core/hook';
import type { Money } from '../core/pricing';
import type { SettingsResponse } from '../server/app';
import { HookLine } from '../ui/screens/HookReplay';
import { Shell } from '../ui/Shell';
import { getJson, loadFixture, removeTempDirs } from './jsonl';
import { textOf } from './liveFixtures';
import { MIN, workingSession } from './replayFixtures';
import { renderSeeded } from './screens';
import { liveResponse, NOW } from './shellFixtures';
import { said } from './statementText';

// Spec Behaviour 10 and Failure 39: the one line Settings shows under the hook's timing. The figures of M = 10 are
// those of the Behaviour 10 example. What-if has no notify table (Behaviour 59; notifySentence.test.ts).

afterEach(async () => {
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

// Spec ui-declutter-and-cache-actions Behaviour 65: "About <n> alerts a day. Saves at most <T> tokens (<estimate>)." The
// most the hook could have saved is its near misses. Whether <n> keeps a decimal is not said, so 6 and 6.0 both pass.
const EXAMPLE = /about 6(?:\.0)? alerts a day\. saves at most 2\.3m tokens \(~\$18\)\./;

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

  // Spec ui-declutter-and-cache-actions Behaviour 1: Settings' text holds no "away gap". What the help line says instead is not stated.
  it('is not named by the Settings line, which has no table and no zeros', () => {
    const markup = render(createElement(HookLine, { hook: noGaps() }));

    const text = textOf(markup);
    expect({ awayGap: text.includes('away gap'), table: markup.includes('<table'), zero: /\b0\b/.test(text) }).toEqual({ awayGap: false, table: false, zero: false });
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

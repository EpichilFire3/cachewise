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
import { renderSeeded, withoutPopovers } from './screens';
import { liveResponse, NOW } from './shellFixtures';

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

/** The text a reader sees before any popover opens, with no space left before a comma or colon by a tag. */
const lineOf = (markup: string): string => textOf(withoutPopovers(markup)).replace(/\s+([,:])/g, '$1');

// Spec e2-tokens-first Behaviour 20 with ticket #93 Behaviour 2 to 4 and 8: near misses and the ceiling each as tokens
// and one estimate with more; Settings does not say "at API prices".
const EXAMPLE = '10 min before cold: 6.0 notifies a day, near misses at most 2.3m tokens (~$18 more), ceiling 5.1m tokens (~$46 more)';

describe('HookLine', () => {
  const rows: { current: number; line: string }[] = [
    { current: 10, line: EXAMPLE },
    {
      current: 20,
      line: '20 min before cold: 7.6 notifies a day, near misses at most 1.9m tokens (~$15 more), ceiling 4.7m tokens (~$43 more)',
    },
  ];

  it.each(rows)('reads the row of the current M, $current', ({ current, line }) => {
    expect(lineOf(render(createElement(HookLine, { hook: hookAt(current) })))).toContain(line);
  });

  // Ticket #93 Failure 4: "A model with no price shows "no price" and no dollar figure"; Behaviour 8: Settings never says "at API prices".
  it('says no price for near misses with none, and gives the ceiling the one dollar figure', () => {
    const line = lineOf(render(createElement(HookLine, { hook: { ...hookAt(10, 41), rows: [UNPRICED_NEAR_MISSES] } })));

    expect(line).toMatch(/10 min before cold: 6\.0 notifies a day, near misses at most 2\.3m tokens \(no price\b[^)$]*\), ceiling 2\.8m tokens \(~\$28 more\)/);
    expect({ dollars: line.split('$').length - 1, mentions: line.split('at api prices').length - 1 }).toEqual({ dollars: 1, mentions: 0 });
  });

  // Failure 39: "there are no away gaps to replay", no table and no zeros.
  it('says that there is no away gap, with no table and no zeros', () => {
    const markup = render(createElement(HookLine, { hook: noGaps() }));

    const text = textOf(markup);
    expect({ said: text.includes('no away gaps to replay'), table: markup.includes('<table'), zero: /\b0\b/.test(text) }).toEqual({
      said: true,
      table: false,
      zero: false,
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

    expect(lineOf(markup)).toContain(EXAMPLE);
  });
});

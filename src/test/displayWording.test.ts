import { createElement, type ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HookReplay as Hook, HookRow } from '../core/hook';
import type { Money } from '../core/pricing';
import type { LiveResponse } from '../server/liveRoutes';
import { HookLine } from '../ui/screens/HookReplay';
import { LiveSettings } from '../ui/screens/LiveSettings';
import { fakeNotification, textOf } from './liveFixtures';
import { renderSeeded } from './screens';
import { selectLabelled } from './settingRows';
import { liveResponse, NOW } from './shellFixtures';
import { said } from './statementText';

// Ticket #31 (a browser pass; no spec, the ticket body is the authority): the hook line over a range and the lead time
// at one minute.

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const exact = (value: number): Money => ({ point: value, low: value, high: value });

/** One current row; 3 in the ceiling, 1 back in time and 1 never resumed make the 5 notifies. */
function hookOf(patch: Partial<HookRow>): Hook {
  const row: HookRow = {
    minutes: 10,
    current: true,
    notifies: 5,
    perDay: 5,
    nearMisses: { count: 2, money: exact(17.75), tokens: 2_300_000, pricedTokens: 2_300_000 },
    ceiling: { count: 3, money: exact(45.93), tokens: 5_100_000, pricedTokens: 5_100_000 },
    backInTime: 1,
    neverResumed: 1,
    ...patch,
  };
  return { gaps: 5, unpricedGaps: 0, rows: [row], inputs: { prices: {}, days: 1 } };
}

const render = (screen: ReactElement): string => renderSeeded([], screen, NOW);

const lineText = (hook: Hook): string => textOf(render(createElement(HookLine, { hook })));

/** The ticket's near-miss figure, "$14.20 to $22.19". */
const RANGE = hookOf({ nearMisses: { count: 2, money: { point: 17.75, low: 14.2, high: 22.19 }, tokens: 2_300_000, pricedTokens: 2_300_000 } });

describe('HookLine over a near-miss range', () => {
  it('does not put "up to" in front of two amounts', () => {
    expect(lineText(RANGE)).not.toMatch(/up to \$[\d.,]+ (to|-|and|or) \$/);
  });

  it('still says the near-miss figure is the most the hook could have saved', () => {
    const text = said(render(createElement(HookLine, { hook: RANGE })));

    // Spec ui-declutter-and-cache-actions Behaviour 3: the point, in whole dollars from $10 on; Behaviour 65: "Saves at most <T> tokens (<estimate>)."
    expect(text).toContain('saves at most 2.3m tokens (~$18)');
  });
});

// Spec ui-declutter-and-cache-actions Behaviour 4: a length reads "3 min", so one and two take the same word.
const minuteRows: { minutes: number; words: RegExp; wrong: RegExp }[] = [
  { minutes: 1, words: /\b1 min\b/, wrong: /\b1 (?:mins|minutes)\b/ },
  { minutes: 2, words: /\b2 min\b/, wrong: /\b2 (?:mins|minute)\b/ },
];

describe('minutes before cold', () => {
  // Behaviour 65: Settings names the lead time in its select, "10 min", and not in the help line under it.
  it.each(minuteRows)('are written in the right number in the lead time select at $minutes', ({ minutes, words, wrong }) => {
    fakeNotification('granted');
    const base = liveResponse([]);
    const live: LiveResponse = { ...base, settings: { ...base.settings, notifyBeforeMinutes: minutes } };

    const text = selectLabelled(renderSeeded([[['live'], live]], createElement(LiveSettings), NOW), 'Lead time').selected.join(' ');

    expect({ said: words.test(text), wrong: wrong.test(text) }).toEqual({ said: true, wrong: false });
  });
});

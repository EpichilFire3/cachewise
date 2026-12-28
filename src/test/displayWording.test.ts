import { createElement, type ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HookReplay as Hook, HookRow } from '../core/hook';
import type { Money } from '../core/pricing';
import { HookLine } from '../ui/screens/HookReplay';
import { textOf } from './liveFixtures';
import { renderSeeded } from './screens';
import { NOW } from './shellFixtures';

// Ticket #31 (a browser pass; no spec, the ticket body is the authority): the hook line over a range and
// at one minute.

afterEach(() => {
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

  // The wording is not stated: "up to" the figure, or any sentence with "most" or "maximum", is accepted.
  it('still says the near-miss figure is the most the hook could have saved', () => {
    const text = lineText(RANGE);

    // Spec ui-declutter-and-cache-actions Behaviour 3: the point, in whole dollars from $10 on.
    expect({ figure: text.includes('2.3m tokens (~$18'), most: /up to 2\.3m tokens \(~\$18|\bmost\b|\bmaximum\b/.test(text) }).toEqual({ figure: true, most: true });
  });
});

// Spec ui-declutter-and-cache-actions Behaviour 4: a length reads "3 min", so one and two take the same word.
const minuteRows: { minutes: number; words: RegExp; wrong: RegExp }[] = [
  { minutes: 1, words: /\b1 min\b/, wrong: /\b1 (?:mins|minutes)\b/ },
  { minutes: 2, words: /\b2 min\b/, wrong: /\b2 (?:mins|minute)\b/ },
];

describe('minutes before cold', () => {
  it.each(minuteRows)('are written in the right number in the hook line at $minutes', ({ minutes, words, wrong }) => {
    const text = lineText(hookOf({ minutes }));

    expect({ said: words.test(text), wrong: wrong.test(text) }).toEqual({ said: true, wrong: false });
  });
});

import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReplayResult } from '../core/replay';
import { compareOptions } from '../core/verdict';
import { Replay } from '../ui/screens/Replay';
import { MIN, OPTION_NAMES } from './replayFixtures';
import { renderSeeded } from './screens';
import { NOW } from './shellFixtures';
import { said, tableHeaded } from './statementText';
import { attrOf } from './theme';
import { withBreaks } from './timeAxisRig';
import { costing, responseOf, sectionUnder, type ChoiceId, type Figure } from './verdictFixtures';

// Spec Behaviour 54, 57 and 58: the sentence at a 12% saving, the one case in which everything on the 5-minute cache is
// an option, and the line on keep-warm pings. What was done costs $100 in every history here, over 40 breaks in 3
// sessions, so the 2% tie is $2. Text is lower case (statementText.ts).

afterEach(() => {
  vi.useRealTimers();
});

const BARS = 'which setting is cheapest?';
const FIVE_MINUTE = '5-minute cache: everything';
const NOT_YET = 'not available yet';

type Choices = Partial<Record<ChoiceId, Figure>>;

const at = (cost: number, pings = 0): Figure => ({ cost, written: 4_000_000, pings });

const screenOf = (choices: Choices, served: Pick<ReplayResult, 'leftBehind'> = {}): string => {
  const result: ReplayResult = { ...withBreaks(costing(choices)), ...served };
  return renderSeeded([[['replay'], responseOf(result)]], createElement(Replay), NOW);
};

describe('the opening sentence at a 12% saving', () => {
  it('names the main chat option with the estimate, the share, the breaks and the sessions', () => {
    expect(said(screenOf({ mainOn1h: at(88) }))).toContain('1-hour cache: main chat would have saved ~$12 (12%) over your 40 breaks in 3 sessions.');
  });
});

// Behaviour 57: "when All 5-minute is cheaper than what the person did by more than the tie, it is listed as the option
// "5-minute cache: everything"".
describe('everything on the 5-minute cache', () => {
  const bounds: { what: string; cost: number; listed: boolean }[] = [
    { what: 'is no option when it saves exactly 2%', cost: 98, listed: false },
    { what: 'is an option when it saves just over 2%', cost: 97.5, listed: true },
    { what: 'is no option when it costs more', cost: 110, listed: false },
  ];

  it.each(bounds)('$what', ({ cost, listed }) => {
    const { options } = compareOptions(costing({ all5m: at(cost) }));

    expect(options.some((option) => option.id === 'all5m')).toBe(listed);
  });

  it('is a row of the table beside the three 1-hour options', () => {
    const { rows } = tableHeaded(sectionUnder(screenOf({ all5m: at(95), all1h: at(90) }), BARS), /^vs you$/);
    const names = [...Object.values(OPTION_NAMES), FIVE_MINUTE];

    expect({ rows: rows.length, missing: names.filter((name) => !rows.some((row) => (row[0] ?? '').startsWith(name))) }).toEqual({ rows: 4, missing: [] });
  });

  it('has a bar', () => {
    const bars = sectionUnder(screenOf({ all5m: at(95), all1h: at(90) }), BARS).split('<table')[0] ?? '';

    expect(said(bars)).toContain(FIVE_MINUTE);
  });

  it('opens the screen when it is the cheapest', () => {
    expect(said(screenOf({ all5m: at(90) }))).toContain(`${FIVE_MINUTE} would have saved ~$10 (10%) over your 40 breaks in 3 sessions.`);
  });
});

// Behaviour 58: "When a ping option is cheaper than the best settable option by more than the tie, one line follows the
// comparison".
describe('the line on keep-warm pings', () => {
  const PINGS_BEAT = { smartKeepWarm: at(85, 5), mainOn1h: at(88) };

  // The helpers option is named in the comparison alone, so its last mention is in the bars or the table.
  it('follows the comparison with what pings would have saved', () => {
    const text = said(screenOf(PINGS_BEAT));
    const line = text.indexOf('not available yet: keep-warm pings would have saved ~$15.');

    expect({ shown: line >= 0, afterComparison: line > Math.max(text.indexOf('vs you'), text.lastIndexOf(OPTION_NAMES.subagentsOn1h)), times: text.split(NOT_YET).length - 1 }).toEqual({ shown: true, afterComparison: true, times: 1 });
  });

  // Behaviour 58 links the line to the concept's keep-warm scene; each scene has its own address (Behaviour 75), and
  // this one is named keep-warm (Behaviour 77). The panel "Cache left behind" links to the flush scene with or without the
  // line (Behaviour 63), so the line's own link is the one that comes and goes with it. The panel's figures travel with
  // the served answer: here, one session that has ended.
  it('links to the concept', () => {
    const ended = { count: 1, tokens: 240_000, heldMs: 60 * MIN };
    const leftBehind = { ended, summaries: { count: 0, tokens: 0, heldMs: 0 }, total: ended };
    const conceptLinks = (choices: Choices): string[] =>
      [...screenOf(choices, { leftBehind }).matchAll(/<a\b[^>]*>/g)].map((m) => attrOf(m[0], 'href') ?? '').filter((href) => href.startsWith('#/concept')).sort();

    expect({ withLine: conceptLinks(PINGS_BEAT), withoutLine: conceptLinks({ mainOn1h: at(88) }) }).toEqual({
      withLine: ['#/concept/flush', '#/concept/keep-warm'],
      withoutLine: ['#/concept/flush'],
    });
  });

  it('is absent when pings beat the best option by less than the tie', () => {
    const text = said(screenOf({ smartKeepWarm: at(87, 5), mainOn1h: at(88) }));

    expect({ drawn: text.includes(BARS), line: text.includes(NOT_YET) }).toEqual({ drawn: true, line: false });
  });

  const savings: { what: string; choices: Choices; saved: number | null }[] = [
    { what: 'nothing when they beat the best option by exactly 2% of what was paid', choices: { smartKeepWarm: at(86, 5), mainOn1h: at(88) }, saved: null },
    { what: 'their saving when they beat it by just over 2%', choices: { smartKeepWarm: at(85.5, 5), mainOn1h: at(88) }, saved: 14.5 },
    { what: 'their saving when no option wins', choices: { smartKeepWarm: at(80, 5) }, saved: 20 },
    { what: 'the saving of fixed pings when those are the ones that win', choices: { fixedPings: at(80, 5), mainOn1h: at(88) }, saved: 20 },
    { what: 'nothing when they cost more than the best option', choices: { smartKeepWarm: at(95, 5), mainOn1h: at(88) }, saved: null },
  ];

  it.each(savings)('has $what', ({ choices, saved }) => {
    const { pingSaved } = compareOptions(costing(choices));

    expect(pingSaved === null ? null : pingSaved.point).toEqual(saved === null ? null : expect.closeTo(saved, 9));
  });
});

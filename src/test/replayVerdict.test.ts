import { describe, expect, it } from 'vitest';
import { compareOptions } from '../core/verdict';
import { humanPrompt, HOUR, SEC, T0, taskNotification, toolResult, toolUse, assistant } from './jsonl';
import { awaySession, MIN, PREFIX, req, session } from './replayFixtures';
import { costing, replayed, type ChoiceId, type Figure } from './verdictFixtures';

// Spec Behaviour 54 and 56: which option What-if names. What was done costs 100 in every case, so a tie is a difference
// of at most 2: "When an option the person can turn on today is cheaper than what they did by more than the tie".

const at = (cost: number, pings = 0): Figure => ({ cost, written: 4_000_000, pings });

describe('the options', () => {
  it('are the main chat, the helpers and everything on the 1-hour cache, and no ping policy', () => {
    const { options } = compareOptions(costing({ fixedPings: at(80, 5), smartKeepWarm: at(70, 5) }));

    expect(options.map((option) => option.id).sort()).toEqual(['all1h', 'mainOn1h', 'subagentsOn1h']);
  });
});

describe('the winner', () => {
  const cases: { what: string; choices: Partial<Record<ChoiceId, Figure>>; winner: { id: ChoiceId; saved: number; share: number } | null }[] = [
    { what: 'nothing for an option cheaper by exactly 2%', choices: { all1h: at(98) }, winner: null },
    { what: 'an option cheaper by just over 2%', choices: { all1h: at(97.5) }, winner: { id: 'all1h', saved: 2.5, share: 0.025 } },
    { what: 'nothing for only dearer options', choices: { all1h: at(110), mainOn1h: at(120), subagentsOn1h: at(130) }, winner: null },
    { what: 'the cheapest of two that win', choices: { all1h: at(92), mainOn1h: at(90) }, winner: { id: 'mainOn1h', saved: 10, share: 0.1 } },
    { what: 'nothing for a cheaper ping policy', choices: { smartKeepWarm: at(80, 5), all1h: at(99) }, winner: null },
    { what: 'the option below which a ping policy is cheaper still', choices: { smartKeepWarm: at(80, 5), subagentsOn1h: at(90) }, winner: { id: 'subagentsOn1h', saved: 10, share: 0.1 } },
  ];

  it.each(cases)('is $what', ({ choices, winner }) => {
    const found = compareOptions(costing(choices)).winner;

    expect(found === null ? null : { id: found.option.id, saved: found.saved.point, share: found.share }).toEqual(
      winner === null ? null : { id: winner.id, saved: expect.closeTo(winner.saved, 9), share: expect.closeTo(winner.share, 9) },
    );
  });
});

describe('the counts of the loaded history', () => {
  /** One session with one away gap of 2 minutes, a background task running through it. */
  const busySession = (): ReturnType<typeof session> => {
    const from = T0 + 5 * HOUR;
    return session(
      [
        humanPrompt(from),
        assistant({ id: 'msg_b1', at: from + SEC, stop: 'tool_use', content: [toolUse('toolu_bg1', 'Bash', { command: 'make', run_in_background: true })] }),
        toolResult(from + 2 * SEC, 'toolu_bg1'),
        req('msg_b2', from + 3 * SEC, { write1h: PREFIX }, 'end_turn'),
        taskNotification(from + 60 * SEC, 'toolu_bg1'),
        humanPrompt(from + 2 * MIN),
        req('msg_b3', from + 2 * MIN + SEC, { read: PREFIX }, 'end_turn'),
      ],
      [],
      'sess-busy',
    );
  };

  // The last reply of each session opens an away gap that has not ended: not a break.
  it('are the away gaps that have ended, a busy one included, and the sessions', () => {
    expect(replayed(awaySession([2 * MIN, 12 * MIN]), busySession()).counts).toEqual({ breaks: 3, sessions: 2 });
  });
});

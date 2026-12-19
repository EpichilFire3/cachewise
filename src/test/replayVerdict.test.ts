import { describe, expect, it } from 'vitest';
import type { Money } from '../core/pricing';
import { buildUp, pingWorth, policyChoices, replayVerdict, settingChoices, type Choice } from '../core/verdict';
import { humanPrompt, HOUR, SEC, T0, taskNotification, toolResult, toolUse, assistant } from './jsonl';
import { awaySession, MIN, PREFIX, replay, req, session } from './replayFixtures';
import { NAMES, replayed, type ChoiceId } from './verdictFixtures';

// Spec e4 Behaviour 1 to 5, 22 and 23: which choice the verdict names. What was done costs 100 in every case,
// so a tie is a difference of at most 2. Lists of names are compared sorted: the spec states no order.

const money = (n: number): Money => ({ point: n, low: n, high: n });
const ACTUAL = money(100);
const PINGS: ChoiceId[] = ['fixedPings', 'smartKeepWarm'];

/** A choice at the cost; a ping policy sent one ping unless given otherwise. */
function at(id: ChoiceId, cost: number, pings = PINGS.includes(id) ? 1 : 0): Choice {
  const [from] = policyChoices(replay());
  if (from === undefined) throw new Error('the replay has no policy but actual');
  return { ...from, id, label: NAMES[id], total: money(cost), isPing: PINGS.includes(id), pings };
}

const idsOf = (choices: Choice[]): string[] => choices.map((choice) => choice.id).sort();

describe('the choices', () => {
  it('are every policy but actual and both settings rows', () => {
    const result = replay();

    expect(idsOf([...policyChoices(result), ...settingChoices(result)])).toEqual(['all1h', 'all5m', 'fixedPings', 'mainOn1h', 'smartKeepWarm', 'subagentsOn1h']);
  });

  it('cannot be set when they are the two ping policies, and can otherwise', () => {
    const result = replay();

    expect(idsOf([...policyChoices(result), ...settingChoices(result)].filter((choice) => choice.isPing))).toEqual(['fixedPings', 'smartKeepWarm']);
  });
});

describe('replayVerdict', () => {
  interface Case {
    what: string;
    choices: Choice[];
    kind: string;
    named: ChoiceId[];
    lead: ChoiceId | null;
    windows: ChoiceId[] | null;
  }

  const cases: Case[] = [
    { what: 'a choice cheaper by exactly 2%', choices: [at('all1h', 98), at('all5m', 130)], kind: 'as-cheap', named: [], lead: null, windows: null },
    { what: 'a choice cheaper by just over 2%', choices: [at('all1h', 97.99), at('all5m', 130)], kind: 'cheapest', named: ['all1h'], lead: 'all1h', windows: null },
    { what: 'only dearer choices', choices: [at('all1h', 110), at('fixedPings', 120)], kind: 'as-cheap', named: [], lead: null, windows: null },
    { what: 'two windows apart by exactly 2%', choices: [at('all1h', 92), at('mainOn1h', 90)], kind: 'tie', named: ['all1h', 'mainOn1h'], lead: 'mainOn1h', windows: null },
    { what: 'two windows apart by just over 2%', choices: [at('all1h', 92.01), at('mainOn1h', 90)], kind: 'cheapest', named: ['mainOn1h'], lead: 'mainOn1h', windows: null },
    { what: 'a window that beats actual tied with one that does not', choices: [at('all1h', 99), at('mainOn1h', 97.5)], kind: 'as-cheap-as-any', named: ['mainOn1h'], lead: 'mainOn1h', windows: null },
    { what: 'a ping policy alone, windows within 2% of actual', choices: [at('smartKeepWarm', 86), at('all1h', 99), at('mainOn1h', 98)], kind: 'cheapest', named: ['smartKeepWarm'], lead: 'smartKeepWarm', windows: [] },
    // The spec's example: the pings save 2.5%, the window 1%.
    { what: 'a ping policy tied with a window that does not beat actual', choices: [at('fixedPings', 97.5), at('all1h', 99)], kind: 'as-cheap-as-any', named: ['fixedPings'], lead: 'fixedPings', windows: [] },
    { what: 'a cheaper ping policy tied with a window that beats actual', choices: [at('fixedPings', 90), at('all1h', 91)], kind: 'as-cheap-as-any', named: ['all1h'], lead: 'all1h', windows: null },
    { what: 'two ping policies tied below one window', choices: [at('fixedPings', 81), at('smartKeepWarm', 80), at('all1h', 90)], kind: 'tie', named: ['fixedPings', 'smartKeepWarm'], lead: 'smartKeepWarm', windows: ['all1h'] },
    { what: 'a ping policy below two tied windows', choices: [at('smartKeepWarm', 80), at('all1h', 92), at('mainOn1h', 90)], kind: 'cheapest', named: ['smartKeepWarm'], lead: 'smartKeepWarm', windows: ['all1h', 'mainOn1h'] },
    { what: 'a ping policy below two windows that do not tie', choices: [at('smartKeepWarm', 80), at('all1h', 92.01), at('mainOn1h', 90)], kind: 'cheapest', named: ['smartKeepWarm'], lead: 'smartKeepWarm', windows: ['mainOn1h'] },
    { what: 'a cheaper ping policy that sent no ping', choices: [at('smartKeepWarm', 80, 0), at('all5m', 90)], kind: 'cheapest', named: ['all5m'], lead: 'all5m', windows: null },
    { what: 'nothing cheaper but a ping policy that sent no ping', choices: [at('smartKeepWarm', 80, 0), at('all5m', 100)], kind: 'as-cheap', named: [], lead: null, windows: null },
  ];

  it.each(cases)('reads $kind for $what', ({ choices, kind, named, lead, windows }) => {
    const verdict = replayVerdict(choices, ACTUAL);

    expect({ kind: verdict.kind, named: idsOf(verdict.named), lead: verdict.lead?.id ?? null, windows: verdict.windows === null ? null : idsOf(verdict.windows) }).toEqual({ kind, named, lead, windows });
  });
});

describe('buildUp', () => {
  interface Side {
    isAmong: boolean;
    named: ChoiceId[];
  }
  const cases: { what: string; policies: Choice[]; lowest: Side | null; highest: Side | null }[] = [
    {
      what: 'the one furthest below and the one furthest above',
      policies: [at('all1h', 90), at('all5m', 110), at('fixedPings', 95), at('smartKeepWarm', 105)],
      lowest: { isAmong: false, named: ['all1h'] },
      highest: { isAmong: false, named: ['all5m'] },
    },
    { what: 'neither side at exactly 2% away', policies: [at('all1h', 98), at('all5m', 102)], lowest: null, highest: null },
    { what: 'both sides at just over 2% away', policies: [at('all1h', 97.99), at('all5m', 102.01)], lowest: { isAmong: false, named: ['all1h'] }, highest: { isAmong: false, named: ['all5m'] } },
    { what: 'two tied lowest', policies: [at('all1h', 90), at('fixedPings', 92)], lowest: { isAmong: true, named: ['all1h', 'fixedPings'] }, highest: null },
    { what: 'two tied highest', policies: [at('all5m', 110), at('fixedPings', 108)], lowest: null, highest: { isAmong: true, named: ['all5m', 'fixedPings'] } },
    { what: 'the one of two tied that is more than a tie from actual', policies: [at('all1h', 97.5), at('fixedPings', 99)], lowest: { isAmong: true, named: ['all1h'] }, highest: null },
    { what: 'no ping policy that sent no ping', policies: [at('smartKeepWarm', 80, 0), at('all5m', 110)], lowest: null, highest: { isAmong: false, named: ['all5m'] } },
  ];

  it.each(cases)('names $what', ({ policies, lowest, highest }) => {
    const found = buildUp(policies, ACTUAL);

    const side = (s: typeof found.lowest): { isAmong: boolean; named: string[] } | null => (s === null ? null : { isAmong: s.isAmong, named: idsOf(s.named) });
    expect({ lowest: side(found.lowest), highest: side(found.highest) }).toEqual({ lowest, highest });
  });
});

describe('pingWorth', () => {
  const curve = (...values: [number, number][]): { minutes: number; value: number; probability: number }[] =>
    values.map(([minutes, value]) => ({ minutes, value, probability: 0.5 }));

  const cases = [
    { what: 'the time the value falls to zero', points: curve([5, 0.04], [42, 0], [480, -0.01]), worth: { kind: 'until', minutes: 42 } },
    { what: 'the first fall when the value rises again', points: curve([5, 0.04], [42, 0], [100, 0.03], [200, 0], [480, -0.01]), worth: { kind: 'until', minutes: 42 } },
    { what: 'the fall after a start below zero', points: curve([0, -0.01], [5, 0.04], [42, 0], [480, -0.01]), worth: { kind: 'until', minutes: 42 } },
    { what: 'never for a value at or below zero throughout', points: curve([0, -0.01], [5, 0], [480, -0.01]), worth: { kind: 'never' } },
    { what: 'always for a value above zero to 8 hours', points: curve([0, 0.04], [5, 0.03], [480, 0.01]), worth: { kind: 'always' } },
  ];

  it.each(cases)('gives $what', ({ points, worth }) => {
    expect(pingWorth(points)).toEqual(worth);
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

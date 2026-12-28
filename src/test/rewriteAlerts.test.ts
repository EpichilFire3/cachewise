import { describe, expect, it } from 'vitest';
import { findAlertRewrites, type AlertRewrite, type RewriteCause } from '../core/rewrites';
import { alertText } from '../core/wording';
import { MODEL, SEC, T0 } from './jsonl';
import { liveSession } from './liveFixtures';
import { MIN } from './replayFixtures';
import { recordedLines, type Turn } from './requestRecords';
import { SWITCHED_MODEL } from './rewriteTotalsFixtures';
import { customTitle } from './titles';

// Ticket #39: a request that is a rewrite with the cause model switch, early prefix change or unknown and
// at least 20,000 rewritten tokens sends a rewrite alert; expiry, compaction and a first write do not. The
// alert names the session, the conversation (the session, or the subagent run by its name away from its parent,
// ticket #50 Behaviour 13), the cause and what changed, the rewritten tokens and the extra cost, or "no price".
// liveSession prices model-w (liveFixtures.ts): $3 per million input, write 5m x1.25, 1h x2, read x0.1,
// verified. A rewrite's tokens are what the request before it cached less what this one read, at most
// what this one wrote; every first request below caches 100,000.

const PRICED = 'model-w';

/** Recorded, priced: starts at T0, replies 5 s later having written 100,000 on the 5-minute window. */
const first = (fields: Partial<Turn> = {}): Turn => ({ id: 'msg_1', at: T0 + 5 * SEC, startAt: T0, usage: { write5m: 100_000 }, model: PRICED, ...fields });

/** Recorded, priced: starts a minute after `first`, reads nothing and writes 30,000: 30,000 rewritten tokens. */
const second = (fields: Partial<Turn> = {}): Turn => ({ id: 'msg_2', at: T0 + 65 * SEC, startAt: T0 + 60 * SEC, usage: { write5m: 30_000 }, model: PRICED, ...fields });

const sessionOf = (turns: Turn[]) => liveSession([customTitle('Compaction study', 'sess-1'), ...recordedLines(turns)]);

function onlyAlert(found: AlertRewrite[]): AlertRewrite {
  const [alert] = found;
  if (alert === undefined || found.length !== 1) throw new Error(`the fixture gives ${found.length} alert rewrites, not 1`);
  return alert;
}

const textOf = (alert: AlertRewrite): string => {
  const { title, body } = alertText(alert);
  return `${title} ${body}`.toLowerCase();
};

describe('findAlertRewrites cause', () => {
  const rows: { name: string; turns: Turn[]; causes: RewriteCause[] }[] = [
    { name: 'a tools change inside the window', turns: [first(), second({ shape: 'more tools' })], causes: ['early prefix change'] },
    { name: 'a model change inside the window', turns: [first(), second({ model: SWITCHED_MODEL })], causes: ['model switch'] },
    { name: 'records that show no change', turns: [first(), second()], causes: ['unknown'] },
    {
      name: 'no request records and no visible change',
      turns: [
        { id: 'msg_1', at: T0, usage: { write5m: 100_000 }, model: PRICED },
        { id: 'msg_2', at: T0 + MIN, usage: { write5m: 30_000 }, model: PRICED },
      ],
      causes: ['unknown'],
    },
    { name: 'a start 6 minutes after a 5-minute write', turns: [first(), second({ startAt: T0 + 6 * MIN, at: T0 + 6 * MIN + 10 * SEC })], causes: [] },
    {
      name: 'a model change after the window, whose cause is expiry',
      turns: [first(), second({ startAt: T0 + 6 * MIN, at: T0 + 6 * MIN + 10 * SEC, model: SWITCHED_MODEL })],
      causes: [],
    },
    { name: 'a compaction between the requests', turns: [first(), second({ compactionBefore: T0 + 30 * SEC })], causes: [] },
  ];

  it.each(rows)('gives $causes for $name', ({ turns, causes }) => {
    expect(findAlertRewrites([sessionOf(turns)]).map((a) => a.rewrite.cause)).toEqual(causes);
  });
});

describe('findAlertRewrites threshold', () => {
  // At least 20,000 rewritten tokens; the ticket gives 19,000 as one that does not alert.
  const rows: { name: string; written: number; tokens: number[] }[] = [
    { name: '19,000 rewritten tokens', written: 19_000, tokens: [] },
    { name: '19,999 rewritten tokens, one under the floor', written: 19_999, tokens: [] },
    { name: '20,000 rewritten tokens, at the floor', written: 20_000, tokens: [20_000] },
    { name: '30,000 rewritten tokens', written: 30_000, tokens: [30_000] },
  ];

  it.each(rows)('gives $tokens for $name', ({ written, tokens }) => {
    const turns = [first(), second({ shape: 'more tools', usage: { write5m: written } })];

    expect(findAlertRewrites([sessionOf(turns)]).map((a) => a.rewrite.tokens)).toEqual(tokens);
  });
});

describe('findAlertRewrites first writes', () => {
  it('sends none for the first request of a session', () => {
    expect(findAlertRewrites([sessionOf([first()])])).toEqual([]);
  });

  it('sends none for the first request of a subagent run', () => {
    const session = liveSession(recordedLines([first()]), 'sess-1', [recordedLines([first({ id: 'msg_a1', at: T0 + 2 * MIN + 5 * SEC, startAt: T0 + 2 * MIN })])]);

    expect(findAlertRewrites([session])).toEqual([]);
  });
});

describe('findAlertRewrites conversation', () => {
  it("gives no run for a rewrite of the session's own", () => {
    expect(findAlertRewrites([sessionOf([first(), second({ shape: 'more tools' })])]).map((a) => a.run)).toEqual([null]);
  });

  it('gives the subagent run for a rewrite in that run', () => {
    const run = recordedLines([
      first({ id: 'msg_a1', at: T0 + 2 * MIN + 5 * SEC, startAt: T0 + 2 * MIN }),
      second({ id: 'msg_a2', at: T0 + 3 * MIN + 5 * SEC, startAt: T0 + 3 * MIN, shape: 'more tools' }),
    ]);
    const session = liveSession(recordedLines([first()]), 'sess-1', [run]);

    expect(findAlertRewrites([session]).map((a) => a.run?.id ?? null)).toEqual(['agent-0']);
  });
});

describe('findAlertRewrites collections', () => {
  it('gives none for no sessions', () => {
    expect(findAlertRewrites([])).toEqual([]);
  });

  it('gives one for each of two sessions with one alerting rewrite each', () => {
    const one = recordedLines([first(), second({ shape: 'more tools' })], 'sess-1');
    const two = recordedLines([first(), second({ shape: 'more tools', usage: { write5m: 20_000 } })], 'sess-2');

    const found = findAlertRewrites([liveSession(one, 'sess-1'), liveSession(two, 'sess-2')]);

    expect(found.map((a) => a.rewrite.tokens).sort((x, y) => x - y)).toEqual([20_000, 30_000]);
  });
});

describe('alertText', () => {
  const toolsChange = (): AlertRewrite => onlyAlert(findAlertRewrites([sessionOf([first(), second({ shape: 'more tools' })])]));

  it('names the session by its title', () => {
    expect(textOf(toolsChange())).toContain('compaction study');
  });

  it('names the cause early prefix change and the changed part tools', () => {
    const text = textOf(toolsChange());

    expect(['start of the prompt changed', 'tools'].filter((part) => !text.includes(part))).toEqual([]);
  });

  // Spec ui-declutter Behaviour 2 (ticket #93): 30,000 reads "30K", the word tokens after it.
  it('names the 30,000 rewritten tokens', () => {
    expect(textOf(toolsChange())).toContain('30k tokens');
  });

  // Ticket #73, Behaviour 32 and 33: the alert names each cause by its plain name.
  const causes: { cause: RewriteCause; plainName: string; turn: Turn }[] = [
    { cause: 'model switch', plainName: 'model changed', turn: second({ model: SWITCHED_MODEL }) },
    { cause: 'unknown', plainName: 'cause not found', turn: second() },
  ];

  it.each(causes)('names the cause $cause', ({ plainName, turn }) => {
    expect(textOf(onlyAlert(findAlertRewrites([sessionOf([first(), turn])])))).toContain(plainName);
  });

  // 100,000 rewritten tokens on a 1-hour write at $3 per million: 100,000 x 3e-6 x (2 - 0.1) = 0.57.
  it('shows the extra cost of $0.57 for 100,000 tokens rewritten on a 1-hour write', () => {
    const turns = [first({ usage: { write1h: 100_000 } }), second({ shape: 'more tools', usage: { write1h: 100_000 } })];

    expect(textOf(onlyAlert(findAlertRewrites([sessionOf(turns)])))).toMatch(/\$0\.57(00)?(?!\d)/);
  });

  // The jsonl.ts default model has no price-file entry.
  it('shows the tokens and no price for a model with no price-file entry', () => {
    const turns = [first({ model: MODEL }), second({ model: MODEL, shape: 'more tools' })];

    const text = textOf(onlyAlert(findAlertRewrites([sessionOf(turns)])));

    expect({ tokens: text.includes('30k tokens'), noPrice: text.includes('no price') }).toEqual({ tokens: true, noPrice: true });
  });

  // Ticket #50, Behaviour 13: with no task metadata, "subagent (<parent session name>)" away from the parent.
  it('names a run with no task subagent (compaction study)', () => {
    const run = recordedLines([
      first({ id: 'msg_a1', at: T0 + 2 * MIN + 5 * SEC, startAt: T0 + 2 * MIN }),
      second({ id: 'msg_a2', at: T0 + 3 * MIN + 5 * SEC, startAt: T0 + 3 * MIN, shape: 'more tools' }),
    ]);
    const session = liveSession([customTitle('Compaction study', 'sess-1'), ...recordedLines([first()])], 'sess-1', [run]);

    expect(textOf(onlyAlert(findAlertRewrites([session])))).toContain('subagent (compaction study)');
  });
});

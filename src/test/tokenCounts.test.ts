import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildLiveCards, type LiveCard as Card } from '../core/live';
import type { Money } from '../core/pricing';
import { replayHistory, type PolicyId } from '../core/replay';
import { tokenTotal, type RequestView } from '../core/sessions';
import { figureTip } from '../core/wording';
import type { ReplayResponse } from '../server/app';
import { LiveCard } from '../ui/components/LiveCard';
import { formatTokens } from '../ui/lib/format';
import { Replay } from '../ui/screens/Replay';
import { assistant, HOUR, humanPrompt, jsonl, loadFixture, onlyId, removeTempDirs, SEC, T0, type Usage } from './jsonl';
import { ctxAt, liveReq, liveSession, NO_ADVICE, textOf, WAKE_1H } from './liveFixtures';
import { MIN, policy, PREFIX, PRICES, req, session } from './replayFixtures';
import { detailMarkup, popovers, renderSeeded, sessionsMarkup } from './screens';
import { tableHeaded } from './statementText';
import { served } from './servedReplay';
import { runPaths } from './titles';

// Spec Behaviour 51 (Addendum 2): wherever a cost is shown for a session, a subagent run, a request or
// a policy, its token count is shown beside it: uncached input + cache read + cache write + output,
// rounded, the exact count in its tooltip (spec ui-declutter Behaviour 2 and 6, ticket #93). Sessions rolls subagent runs in; Replay shows each policy's tokens as it
// re-prices them, pings included; each live card shows the tokens of every row of its cost table (Behaviour 39, ticket #98).

afterEach(async () => {
  vi.useRealTimers();
  await removeTempDirs();
});

const NO_TOKENS: RequestView['tokens'] = { input: 0, read: 0, write5m: 0, write1h: 0, writeUnsplit: 0, output: 0 };

describe('tokenTotal', () => {
  const rows: { name: string; tokens: RequestView['tokens']; total: number }[] = [
    { name: '3 uncached, 90,000 read, 10,000 written for 1 hour and 500 output tokens', tokens: { ...NO_TOKENS, input: 3, read: 90_000, write1h: 10_000, output: 500 }, total: 100_503 },
    {
      name: '10,000 written across 5-minute, 1-hour and unsplit writes',
      tokens: { input: 3, read: 90_000, write5m: 4_000, write1h: 5_000, writeUnsplit: 1_000, output: 500 },
      total: 100_503,
    },
    { name: 'no tokens', tokens: NO_TOKENS, total: 0 },
  ];

  it.each(rows)('totals $name as $total', ({ tokens, total }) => {
    expect(tokenTotal(tokens)).toBe(total);
  });
});

describe('formatTokens', () => {
  // Spec ui-declutter Behaviour 2 (ticket #93): 10,000 to 999,999 as whole K; Failure 55 quotes "0 tokens".
  const rows: { n: number; text: string }[] = [
    { n: 100_503, text: '101K tokens' },
    { n: 0, text: '0 tokens' },
  ];

  it.each(rows)('reads $n as $text', ({ n, text }) => {
    expect(formatTokens(n)).toBe(text);
  });
});

// Spec ui-declutter Behaviour 6 and Failure 4: a tooltip holds the exact count of a rounded figure and the dollar range
// when low and high differ, and nothing else.
describe('figureTip', () => {
  const rows: { name: string; tokens: number; cost: Money; tip: string }[] = [
    { name: 'the exact count and the range', tokens: 423_152, cost: { point: 1.058, low: 0.85, high: 1.32 }, tip: '423,152 tokens. $0.85 to $1.32.' },
    { name: 'the exact count alone at a confirmed price', tokens: 423_152, cost: { point: 1.058, low: 1.058, high: 1.058 }, tip: '423,152 tokens.' },
  ];

  it.each(rows)('holds $name', ({ tokens, cost, tip }) => {
    expect(figureTip(tokens, cost)).toBe(tip);
  });
});

// claude-sonnet-5-5 is priced by the shipped price file (as replayApi.test.ts uses it), so every cost
// shown here is a priced one with its token count beside it.
const SONNET = 'claude-sonnet-5-5';
const SESSION_ID = 'c0ffee12-tokens';
const paths = runPaths('proj-a', SESSION_ID, 'agent-7f3e91');

function sonnet(id: string, at: number, usage: Usage): string {
  return assistant({ id, at, model: SONNET, usage });
}

// Own requests 100,503 + 100,497 = 201,000; the subagent run 1,497 + 1,003 = 2,500; rolled in 203,500.
const tokensFixture = {
  [paths.session]: jsonl(
    humanPrompt(T0 - SEC),
    sonnet('msg_1', T0, { input: 3, read: 90_000, write1h: 10_000, output: 500 }),
    sonnet('msg_2', T0 + 30 * SEC, { input: 7, read: 100_000, output: 490 }),
  ),
  [paths.run]: jsonl(sonnet('msg_a1', T0 + 10 * SEC, { input: 1_000, output: 497 }), sonnet('msg_a2', T0 + 20 * SEC, { read: 1_000, output: 3 })),
};

const SCREEN_NOW = T0 + HOUR;

describe('Session detail tokens', () => {
  // Behaviour 51 quotes the request row "100,503 tokens"; the run and session totals are matched as numbers (Ruling 3);
  // the session's count includes its subagent run (Ruling 2).
  const rows: { what: string; text: string }[] = [
    { what: 'the first request', text: '100,503 tokens' },
    { what: 'the second request', text: '100,497' },
    { what: 'the subagent run', text: '2,500' },
    { what: 'the session with its subagent run', text: '203,500' },
  ];

  it.each(rows)('shows $what as $text', async ({ text }) => {
    const loaded = await loadFixture(tokensFixture);

    const markup = await detailMarkup(loaded, onlyId(loaded), SCREEN_NOW);

    expect(textOf(markup)).toContain(text);
  });
});

describe('Sessions token column', () => {
  it("shows the session's tokens with its subagent runs rolled in", async () => {
    const loaded = await loadFixture(tokensFixture);

    const markup = await sessionsMarkup(loaded, SCREEN_NOW);

    expect(textOf(markup)).toContain('203,500');
  });
});

// Ruling 5. Two tool-use requests 12 minutes apart, each with a 100,000-token prefix and no output.
// Every policy spends 200,000 request tokens; fixed pings add 2 pings of a prefix read plus 10 output
// tokens (keepWarmPolicies.test.ts, Behaviour 16): 200,000 + 2 x 100,010 = 400,020.
function twelveMinuteGap() {
  return replayHistory([session([req('msg_1', T0, { write1h: PREFIX }), req('msg_2', T0 + 12 * MIN, { read: PREFIX })])], PRICES);
}

describe('replayHistory token totals', () => {
  const rows: { id: PolicyId; total: number }[] = [
    { id: 'actual', total: 200_000 },
    { id: 'all5m', total: 200_000 },
    { id: 'fixedPings', total: 400_020 },
  ];

  it.each(rows)('spends $total tokens under $id', ({ id, total }) => {
    const result = twelveMinuteGap();

    expect(tokenTotal(policy(result, id).inputs.tokens)).toBe(total);
  });

  // The 5-minute window has expired 12 minutes on, so all 5-minute writes the prefix again instead of reading it.
  it('spends no cache read under all 5-minute when the next request comes 12 minutes later', () => {
    const result = twelveMinuteGap();

    expect(policy(result, 'all5m').inputs.tokens.read).toBe(0);
  });
});

describe('Replay screen tokens', () => {
  // Spec Behaviour 56: the table holds the options a person can turn on, so the pings' 400,020 is not on the screen.
  it("shows an option's token total and not the fixed pings'", () => {
    const response: ReplayResponse = { logDir: '/logs', found: true, replay: served(twelveMinuteGap()) };

    const markup = renderSeeded([[['replay'], response]], createElement(Replay), SCREEN_NOW);

    const text = textOf(markup);
    expect({ option: text.includes('200,000 tokens'), pings: text.includes('400,020') }).toEqual({ option: true, pings: false });
  });
});

// WAKE_1H: 1,000 uncached + 90,000 read + 9,000 written = 100,000 tokens a reply carries; the 5,000 output are not among them.
const WORKING_NOW = T0 + 2 * MIN;

function waitingCard(): Card {
  const view = liveSession([humanPrompt(T0 - SEC), liveReq('msg_1', T0, WAKE_1H, 'end_turn')]);
  const [card] = buildLiveCards([view], { 'sess-1': WORKING_NOW - MIN }, ctxAt(WORKING_NOW, NO_ADVICE));
  if (card === undefined) throw new Error('the fixture session is not live');
  return card;
}

describe('LiveCard tokens', () => {
  // Behaviour 39: the rows Reply now, Reply after and Switch model now each have a cell in the column Tokens.
  it('shows 100K tokens in each row of the cost table', () => {
    const markup = renderSeeded([], createElement(LiveCard, { card: waitingCard() }), WORKING_NOW);

    const { headings, rows } = tableHeaded(markup, /^when$/);
    const at = headings.indexOf('tokens');
    expect(rows.map((row) => /^100k\b/.test(row[at] ?? ''))).toEqual([true, true, true]);
  });

  // Spec ui-declutter Behaviour 6 (ticket #93): the exact count and nothing else, so no kind of token is named.
  it('holds the exact count of the tokens, and no kind of them, in a tooltip', () => {
    const markup = renderSeeded([], createElement(LiveCard, { card: waitingCard() }), WORKING_NOW);

    const tips = popovers(markup);
    expect({ exact: tips.includes('100,000 tokens.'), kinds: tips.filter((tip) => /input|read|writ|output/i.test(tip)) }).toEqual({ exact: true, kinds: [] });
  });
});

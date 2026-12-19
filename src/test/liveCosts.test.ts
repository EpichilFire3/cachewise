import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildLiveCards, type Gate, type LiveCard as Card } from '../core/live';
import type { SessionView } from '../core/sessions';
import type { SessionsResponse } from '../server/app';
import { LiveCard } from '../ui/components/LiveCard';
import { Live } from '../ui/screens/Live';
import { getJson, HOUR, humanPrompt, loadFixture, removeTempDirs, SEC, T0, type Files } from './jsonl';
import { ctxAt, liveReq, liveSession, NO_ADVICE, WAKE_1H } from './liveFixtures';
import { twoSessions, unpricedSession } from './pricedMixFixtures';
import { MIN, times } from './replayFixtures';
import { renderSeeded } from './screens';
import { liveResponse, NOW } from './shellFixtures';
import { said, tips } from './statementText';
import { wideSession } from './wideCostFixtures';

// Spec e2-tokens-first Behaviour 3, 7, 9, 10, 11 and 12 and Failure 26 on Live. Every card's last request is at
// T0 with 100,000 input-side tokens and 5,000 output, written for 1 hour, read at NOW = T0 + 2 min, so it
// expires at 11:00 UTC. model-w: $0.03 now, $0.60 after expiry, penalty $0.57. The wide price of
// wideCostFixtures.ts: $0.03 to $0.05, $0.64 to $1.00, penalty $0.61 to $0.95. Text is lower case.

beforeEach(() => {
  vi.stubEnv('TZ', 'UTC');
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  await removeTempDirs();
});

const UNPRICED_MODEL = 'model-none';

/** A session of one request at T0, on model-w unless another is named. */
function sessionOf(stop: string, model?: string): SessionView {
  return liveSession([humanPrompt(T0 - SEC), liveReq('msg_1', T0, WAKE_1H, stop, model)]);
}

/** 40 past away gaps, `soon` of them of 10 minutes: 3 give P = 0.075, over the threshold 0.1 / 1.9; 2 give 0.05, under it. */
function gateOf(advised: boolean, soon: number): Gate {
  const history = [...times(soon, 10 * MIN), ...times(40 - soon, 10 * HOUR)];
  return { advised, history, closed: history.length };
}

function cardOf(view: SessionView, gate: Gate = NO_ADVICE): Card {
  const [card] = buildLiveCards([view], { [view.id]: NOW }, ctxAt(NOW, gate));
  if (card === undefined) throw new Error('the fixture session is not live');
  return card;
}

const cardMarkup = (card: Card): string => renderSeeded([], createElement(LiveCard, { card }), NOW);

const liveText = (cards: Card[]): string => said(renderSeeded([[['live'], liveResponse(cards)]], createElement(Live), NOW));

describe('LiveCard costs', () => {
  // Behaviour 9, word for word: the first two counts leave the 5,000 output out, the last includes it.
  it('reads the cost line of a priced card', () => {
    expect(said(cardMarkup(cardOf(sessionOf('tool_use'))))).toContain(
      'wake cost now: re-reads 100,000 tokens (about $0.03 at api prices); after expiry: rewrites 100,000 tokens (about $0.60, a penalty of $0.57); last request 105,000 tokens with its reply',
    );
  });

  // Behaviour 3: two decimals on a Live card, where the default would be four under a dollar.
  const twoDecimals: { what: string; gate: Gate; text: RegExp }[] = [
    {
      what: 'the cost line',
      gate: NO_ADVICE,
      text: /re-reads 100,000 tokens \(about \$0\.03 to \$0\.05 at api prices\); after expiry: rewrites 100,000 tokens \(about \$0\.64 to \$1\.00, a penalty of \$0\.61 to \$0\.95\)/,
    },
    { what: 'the model switch line', gate: NO_ADVICE, text: /switching model here now: rewrites 100,000 tokens \(about \$0\.61 to \$0\.95 more\)/ },
    {
      what: 'worth returning before',
      gate: gateOf(true, 3),
      text: /worth returning before 11:00(?::00)?(?:\s?[aApP]\.?[mM]\.?)?: after that it rewrites 100,000 tokens \(about \$0\.61 to \$0\.95 more\)/,
    },
    { what: 'fine to let it cool', gate: gateOf(true, 2), text: /fine to let it cool: waking it then rewrites 100,000 tokens \(about \$0\.64 to \$1\.00\)/ },
  ];

  it.each(twoDecimals)('writes $what to two decimals', ({ gate, text }) => {
    expect(said(cardMarkup(cardOf(wideSession('end_turn'), gate)))).toMatch(text);
  });

  it('keeps the last request count with its reply on a card with no price', () => {
    const text = said(cardMarkup(cardOf(sessionOf('tool_use', UNPRICED_MODEL))));

    expect({ count: text.includes('105,000 tokens with its reply'), dollars: text.includes('$') }).toEqual({ count: true, dollars: false });
  });

  // Behaviour 7: a card with a cost line, a switch line and a recommendation.
  it('says at API prices once', () => {
    const text = said(cardMarkup(cardOf(sessionOf('end_turn'), gateOf(true, 3))));

    expect(text.split('at api prices').length - 1).toBe(1);
  });

  // The working card differs from the calculator-only one by its recommendation, so the popovers it lacks are that one's.
  it('states the cold cost and then the penalty in the calculator only popover', () => {
    const elsewhere = tips(cardMarkup(cardOf(sessionOf('tool_use'))));
    const calculator = tips(cardMarkup(cardOf(sessionOf('end_turn'), gateOf(false, 3))));

    expect(calculator.filter((tip) => !elsewhere.includes(tip))).toContainEqual(
      expect.stringMatching(/100,000 tokens \(about \$0\.60[,)][\s\S]*\$0\.57(?!\d)/),
    );
  });
});

describe('Live exposure line', () => {
  it('writes a range to two decimals', () => {
    expect(liveText([cardOf(wideSession('end_turn'))])).toContain(
      'exposure: a tools or plugin change now would rewrite 100,000 tokens (about $0.61 to $0.95 more at api prices)',
    );
  });

  const oneKind: { what: string; view: SessionView; statement: string }[] = [
    { what: 'every session is priced', view: sessionOf('end_turn'), statement: 'would rewrite 100,000 tokens (about $0.57 more at api prices)' },
    { what: 'no session is priced', view: sessionOf('end_turn', UNPRICED_MODEL), statement: 'would rewrite 100,000 tokens (no price for this model)' },
  ];

  // Failure 26: with none unpriced, or none priced, nothing is added.
  it.each(oneKind)('adds no tokens with no price when $what', ({ view, statement }) => {
    const text = liveText([cardOf(view)]);

    expect({ stated: text.includes(statement), added: text.includes('tokens with no price') }).toEqual({ stated: true, added: false });
  });
});

describe('recent sessions', () => {
  /** Live with no live session, over what GET /api/sessions serves for the files. */
  async function recentText(files: Files): Promise<string> {
    const later = T0 + 6 * HOUR;
    const sessions = await getJson<SessionsResponse>((await loadFixture(files)).app, '/api/sessions');
    return said(
      renderSeeded(
        [
          [['live'], { ...liveResponse([]), now: later }],
          [['sessions'], sessions],
        ],
        createElement(Live),
        later,
      ),
    );
  }

  // Figures from pricedMixFixtures.ts. Behaviour 3 does not name this list, so it has the default four decimals.
  const rows: { what: string; files: Files; statement: string }[] = [
    { what: 'a session whose requests are all priced', files: twoSessions, statement: '19,188 tokens (about $0.0947 to $0.1480)' },
    { what: 'a session with priced and unpriced requests', files: twoSessions, statement: '80,812 tokens (about $0.0925 to $0.1445)' },
    { what: 'a session with nothing priced', files: unpricedSession, statement: '80,812 tokens (no price for this model)' },
  ];

  it.each(rows)('states the cost of $what', async ({ files, statement }) => {
    expect(await recentText(files)).toContain(statement);
  });

  it('says at API prices in the lead-in and not in the rows', async () => {
    const [leadIn = '', ...listed] = (await recentText(twoSessions)).split(/[\d,]+ tokens \(about/);

    expect({ leadIn: leadIn.includes('at api prices'), rows: listed.map((row) => row.includes('at api prices')) }).toEqual({
      leadIn: true,
      rows: [false, false],
    });
  });
});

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
import { said } from './statementText';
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

/** 40 counted breaks, 3 of them of 10 minutes: past the 30 a history sentence needs. */
const HISTORY = [...times(3, 10 * MIN), ...times(37, 10 * HOUR)];
const COUNTED: Gate = { history: HISTORY, closed: HISTORY.length };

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
    // Spec L1 Behaviour 2 and 7 (ticket #81): the cost inside the lead is the last request's tokens at the write price.
    {
      what: 'the cost inside the lead sentence',
      gate: COUNTED,
      text: /reply by 11:00(?::00)?(?:\s?[ap]\.?m\.?)? to stay warm\. after that the next message reads (?:(?! from scratch).)*\$0\.64 to \$1\.00(?!\d)(?:(?! from scratch).)* from scratch\./,
    },
  ];

  it.each(twoDecimals)('writes $what to two decimals', ({ gate, text }) => {
    expect(said(cardMarkup(cardOf(wideSession('end_turn'), gate)))).toMatch(text);
  });

  it('keeps the last request count with its reply on a card with no price', () => {
    const text = said(cardMarkup(cardOf(sessionOf('tool_use', UNPRICED_MODEL))));

    expect({ count: text.includes('105,000 tokens with its reply'), dollars: text.includes('$') }).toEqual({ count: true, dollars: false });
  });

  // Spec L1 Behaviour 7 (ticket #81): the cost inside the lead is the sentence's one figure, 100,000 tokens written for 1 hour.
  it('puts one dollar figure in the lead sentence, the cost after expiry', () => {
    const text = said(cardMarkup(cardOf(sessionOf('end_turn'), COUNTED)));

    const cost = /after that the next message reads (.+?) from scratch\./.exec(text)?.[1] ?? '';

    expect(cost.match(/\$\d+(?:\.\d+)?/g)).toEqual(['$0.60']);
  });

  // Spec L1 Behaviour 14 (ticket #81): the words of the details are those of today, so the cost line says it and the
  // switch line after it does not (spec e2-tokens-first Behaviour 7). The details are read from the cost line on.
  it('says at API prices once in the details', () => {
    const text = said(cardMarkup(cardOf(sessionOf('end_turn'), COUNTED)));

    const [, ...details] = text.split('wake cost now');

    expect(details.map((part) => part.split('at api prices').length - 1)).toEqual([1]);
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

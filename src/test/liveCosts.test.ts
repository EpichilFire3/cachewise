import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildLiveCards, type Gate, type LiveCard as Card } from '../core/live';
import type { SessionView } from '../core/sessions';
import { LiveCard } from '../ui/components/LiveCard';
import { Live } from '../ui/screens/Live';
import { HOUR, humanPrompt, removeTempDirs, SEC, T0 } from './jsonl';
import { ctxAt, liveReq, liveSession, NO_ADVICE, WAKE_1H } from './liveFixtures';
import { MIN, times } from './replayFixtures';
import { renderSeeded } from './screens';
import { liveResponse, NOW } from './shellFixtures';
import { said } from './statementText';
import { wideSession } from './wideCostFixtures';

// Spec e2-tokens-first Behaviour 9 to 12 and Failure 26 on Live, its figures in the format of spec ui-declutter
// Behaviour 2, 3 and 8 (ticket #93): rounded tokens and the point of the cost. Every card's last request is at
// T0 with 100,000 input-side tokens and 5,000 output, written for 1 hour, read at NOW = T0 + 2 min, so it
// expires at 11:00 UTC. model-w: $0.03 now, $0.60 after expiry, penalty $0.57. The wide price of
// wideCostFixtures.ts has the points $0.04, $0.80 and a penalty of $0.76. Text is lower case.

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
  // Behaviour 9's figures in its order: the wake count, which leaves the 5,000 output out and is said once (spec
  // ui-declutter Behaviour 5), the cost now, the cost after expiry and its penalty, then the last request's count, which
  // includes the output. No spec line quotes the words between them.
  it('reads the cost line of a priced card', () => {
    expect(said(cardMarkup(cardOf(sessionOf('tool_use'))))).toMatch(
      /100k tokens \(~\$0\.03\)(?:(?!100k).)*?~\$0\.60(?:(?!100k).)*?~\$0\.57(?:(?!100k).)*?105k tokens/,
    );
  });

  // Spec ui-declutter Behaviour 3: two decimals under $10, the point of the cost and no range.
  const twoDecimals: { what: string; gate: Gate; text: RegExp }[] = [
    {
      what: 'the cost line',
      gate: NO_ADVICE,
      text: /100k tokens \(~\$0\.04\)(?:(?!100k).)*?~\$0\.80(?:(?!100k).)*?~\$0\.76/,
    },
    { what: 'the model switch line', gate: NO_ADVICE, text: /switching model here now: rewrites 100k tokens \(~\$0\.76 more\)/ },
    // Spec L1 Behaviour 2 and 7 (ticket #81): the cost inside the lead is the last request's tokens at the write price.
    {
      what: 'the cost inside the lead sentence',
      gate: COUNTED,
      text: /reply by 11:00 to stay warm\. after that the next message reads 100k tokens \(~\$0\.80\) from scratch\./,
    },
  ];

  it.each(twoDecimals)('writes $what to two decimals', ({ gate, text }) => {
    expect(said(cardMarkup(cardOf(wideSession('end_turn'), gate)))).toMatch(text);
  });

  it('keeps the last request count with its reply on a card with no price', () => {
    const text = said(cardMarkup(cardOf(sessionOf('tool_use', UNPRICED_MODEL))));

    expect({ count: text.includes('105k tokens with its reply'), dollars: text.includes('$') }).toEqual({ count: true, dollars: false });
  });

  // Spec L1 Behaviour 7 (ticket #81): the cost inside the lead is the sentence's one figure, 100,000 tokens written for 1 hour.
  it('puts one dollar figure in the lead sentence, the cost after expiry', () => {
    const text = said(cardMarkup(cardOf(sessionOf('end_turn'), COUNTED)));

    const cost = /after that the next message reads (.+?) from scratch\./.exec(text)?.[1] ?? '';

    expect(cost.match(/\$\d+(?:\.\d+)?/g)).toEqual(['$0.60']);
  });

  // Spec ui-declutter Behaviour 8 (ticket #93): Live says it once, in its own line, and nowhere else.
  it('says at API prices nowhere on a card and once on Live', () => {
    const card = cardOf(sessionOf('end_turn'), COUNTED);
    const mentions = (text: string): number => text.split('at api prices').length - 1;
    const screen = liveText([card, { ...card, sessionId: 'sess-2' }]);

    expect({ card: mentions(said(cardMarkup(card))), screen: mentions(screen), line: screen.includes('costs are estimates at api prices.') }).toEqual({
      card: 0,
      screen: 1,
      line: true,
    });
  });
});

describe('Live exposure line', () => {
  it('writes the point of a cost with a range, to two decimals', () => {
    expect(liveText([cardOf(wideSession('end_turn'))])).toContain('exposure: a tools or plugin change now would rewrite 100k tokens (~$0.76 more)');
  });

  // Spec ui-declutter Failure 4 quotes "no price"; what follows it inside the brackets is not quoted.
  const oneKind: { what: string; view: SessionView; statement: string }[] = [
    { what: 'every session is priced', view: sessionOf('end_turn'), statement: 'would rewrite 100k tokens (~$0.57 more)' },
    { what: 'no session is priced', view: sessionOf('end_turn', UNPRICED_MODEL), statement: 'would rewrite 100k tokens (no price' },
  ];

  // Failure 26: with none unpriced, or none priced, nothing is added.
  it.each(oneKind)('adds no tokens with no price when $what', ({ view, statement }) => {
    const text = liveText([cardOf(view)]);

    expect({ stated: text.includes(statement), added: text.includes('tokens with no price') }).toEqual({ stated: true, added: false });
  });
});

import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildLiveCards, type LiveCard as Card } from '../core/live';
import type { SessionView } from '../core/sessions';
import { LiveCard } from '../ui/components/LiveCard';
import { Live } from '../ui/screens/Live';
import { humanPrompt, removeTempDirs, SEC, T0 } from './jsonl';
import { ctxAt, liveReq, liveSession, WAKE_1H } from './liveFixtures';
import { renderSeeded } from './screens';
import { liveResponse, NOW } from './shellFixtures';
import { said, tableHeaded } from './statementText';
import { wideSession } from './wideCostFixtures';

// Spec Behaviour 36, 39 and 40 (ticket #98) and spec e2-tokens-first Failure 26 on Live, the figures in the format of
// spec ui-declutter Behaviour 2, 3 and 8 (ticket #93): rounded tokens and the point of the cost. Every card's last
// request is at T0 with 100,000 input-side tokens and 5,000 output, written for 1 hour, read at NOW = T0 + 2 min, so it
// expires at 11:00 UTC. model-w: $0.03 now, $0.60 to re-read. The wide price of wideCostFixtures.ts has the points
// $0.04 and $0.80. The row "Switch model now" is the extra over a reply now (the owner's ruling of 2026-12-29): $0.60 - $0.03 =
// $0.57. Text is lower case.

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

function cardOf(view: SessionView): Card {
  const [card] = buildLiveCards([view], { [view.id]: NOW }, ctxAt(NOW));
  if (card === undefined) throw new Error('the fixture session is not live');
  return card;
}

const cardMarkup = (card: Card): string => renderSeeded([], createElement(LiveCard, { card }), NOW);

const liveText = (cards: Card[]): string => said(renderSeeded([[['live'], liveResponse(cards)]], createElement(Live), NOW));

describe('LiveCard costs', () => {
  // Behaviour 39: one row per case with the columns When, Tokens and Cost. The tokens leave the 5,000 output out.
  it('reads the cost table of a priced card', () => {
    const tokens: unknown = expect.stringMatching(/^100k\b/);

    expect(tableHeaded(cardMarkup(cardOf(sessionOf('end_turn'))), /^when$/).rows).toEqual([
      ['reply now', tokens, '~$0.03'],
      ['reply after 11:00', tokens, '~$0.60'],
      ['switch model now', tokens, '~$0.57 extra'],
    ]);
  });

  // Spec ui-declutter Behaviour 3: two decimals under $10, the point of the cost and no range.
  const twoDecimals: { what: string; text: RegExp }[] = [
    { what: 'the reply rows', text: /reply now 100k(?: tokens)? ~\$0\.04(?!\d).*reply after 11:00 100k(?: tokens)? ~\$0\.80(?!\d)/ },
    { what: 'the model switch row', text: /switch model now 100k(?: tokens)? ~\$\d+\.\d{2}(?!\d)/ },
    // Behaviour 36: the cost inside the sentence is the last request's tokens at the write price.
    { what: 'the cost inside the sentence', text: /warm until 11:00\. a late reply re-reads 100k tokens \(~\$0\.80\)\./ },
  ];

  it.each(twoDecimals)('writes $what to two decimals', ({ text }) => {
    expect(said(cardMarkup(cardOf(wideSession('end_turn'))))).toMatch(text);
  });

  // Behaviour 39's Tokens column stays, and spec ui-declutter Failure 4 quotes "no price".
  it('keeps the tokens of each row on a card with no price', () => {
    const markup = cardMarkup(cardOf(sessionOf('end_turn', UNPRICED_MODEL)));
    const row = (when: string): unknown[] => [when, expect.stringMatching(/^100k\b/), expect.stringMatching(/^no price/)];

    expect({ rows: tableHeaded(markup, /^when$/).rows, dollars: /\$\d/.test(said(markup)) }).toEqual({
      rows: [row('reply now'), row('reply after 11:00'), row('switch model now')],
      dollars: false,
    });
  });

  // Behaviour 36: the estimate is the sentence's one figure, 100,000 tokens written for 1 hour.
  it('puts one dollar figure in the sentence, the cost of re-reading', () => {
    const text = said(cardMarkup(cardOf(sessionOf('end_turn'))));

    const cost = /a late reply re-reads (.+?\))/.exec(text)?.[1] ?? '';

    expect(cost.match(/\$\d+(?:\.\d+)?/g)).toEqual(['$0.60']);
  });

  // Spec ui-declutter Behaviour 8 (ticket #93): Live says it once, in its own line, and nowhere else.
  it('says at API prices nowhere on a card and once on Live', () => {
    const card = cardOf(sessionOf('end_turn'));
    const mentions = (text: string): number => text.split('at api prices').length - 1;
    const screen = liveText([card, { ...card, sessionId: 'sess-2' }]);

    expect({ card: mentions(said(cardMarkup(card))), screen: mentions(screen), line: screen.includes('costs are estimates at api prices.') }).toEqual({
      card: 0,
      screen: 1,
      line: true,
    });
  });
});

// Behaviour 40 quotes "Changing tools or plugins now re-reads <T> tokens (<estimate>)."
describe('the last panel of Live', () => {
  it('writes the point of a cost with a range, to two decimals', () => {
    expect(liveText([cardOf(wideSession('end_turn'))])).toContain('changing tools or plugins now re-reads 100k tokens (~$0.80).');
  });

  // Spec ui-declutter Failure 4 quotes "no price"; what follows it inside the brackets is not quoted.
  const oneKind: { what: string; view: SessionView; statement: string }[] = [
    { what: 'every session is priced', view: sessionOf('end_turn'), statement: 'plugins now re-reads 100k tokens (~$0.60).' },
    { what: 'no session is priced', view: sessionOf('end_turn', UNPRICED_MODEL), statement: 'plugins now re-reads 100k tokens (no price' },
  ];

  // Failure 26: with none unpriced, or none priced, nothing is added.
  it.each(oneKind)('adds no tokens with no price when $what', ({ view, statement }) => {
    const text = liveText([cardOf(view)]);

    expect({ stated: text.includes(statement), added: text.includes('tokens with no price') }).toEqual({ stated: true, added: false });
  });
});

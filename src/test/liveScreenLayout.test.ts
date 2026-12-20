import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildLiveCards, type LiveCard as Card } from '../core/live';
import { NO_MONEY } from '../core/pricing';
import { NO_INPUTS } from '../core/sessions';
import type { SessionsResponse } from '../server/app';
import { Live } from '../ui/screens/Live';
import { humanPrompt, removeTempDirs, SEC, T0, type Usage } from './jsonl';
import { ctxAt, liveReq, liveSession } from './liveFixtures';
import { MIN } from './replayFixtures';
import { NO_REWRITES } from './rewriteTotalsFixtures';
import { renderSeeded, withoutPopovers } from './screens';
import { liveResponse, NOW, WAITING } from './shellFixtures';
import { shellScreen } from './shellScreens';
import { said } from './statementText';

// Spec e6-live-card Behaviour 24, 28 and 30 (ticket #81): the Live screen around its cards. The words and the working of
// the exposure sentence are in warmExposure.test.ts, the button's kind in buttonKinds.test.ts and what it does in
// planUsageButton.test.ts. Text is lower case.

beforeEach(() => {
  vi.stubEnv('TZ', 'UTC');
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

const liveMarkup = (cards: Card[]): string => renderSeeded([[['live'], liveResponse(cards)]], createElement(Live), NOW);

/** The card at NOW of a titled session whose last request was at `at`. */
function cardOf(title: string, at: number, usage: Usage, stop: string): Card {
  const view = liveSession([humanPrompt(at - SEC), liveReq(`msg_${title}`, at, usage, stop)], `sess-${title}`);
  const [card] = buildLiveCards([view], { [view.id]: NOW - SEC }, ctxAt(NOW));
  if (card === undefined) throw new Error('the fixture session is not live');
  return { ...card, title };
}

const EXPLANATION =
  'claude keeps what it has read of your conversation in a cache for a few minutes or an hour after each request. while it is warm your next message is cheap; once it is cold, claude reads the whole conversation from scratch.';
const LINK = /<a\b[^>]*\shref="#\/guide\/live-card"[^>]*>([\s\S]*?)<\/a>/;

describe('the cards on Live', () => {
  // The server lists the most recent request first. Ending-soon's 5-minute window ends at 10:04, ending-later's 1-hour one at 11:00.
  it('are drawn waiting first, the window ending soonest before the others, then working', () => {
    const cards = [
      cardOf('Busy', T0 + MIN, { write1h: 100_000 }, 'tool_use'),
      cardOf('Ending-later', T0, { write1h: 100_000 }, 'end_turn'),
      cardOf('Ending-soon', T0 - MIN, { write5m: 100_000 }, 'end_turn'),
    ];

    const text = said(liveMarkup(cards));

    const drawn = ['busy', 'ending-later', 'ending-soon'].map((title) => ({ title, at: text.indexOf(title) })).filter(({ at }) => at >= 0);
    expect(drawn.sort((a, b) => a.at - b.at).map(({ title }) => title)).toEqual(['ending-soon', 'ending-later', 'busy']);
  });
});

describe('the line that explains the cache', () => {
  it('stands under the page title and above the cards, followed by its link to the Guide', async () => {
    const page = await shellScreen({ name: 'live' });
    const from = page.slice(page.indexOf('<h1'));
    const above = from.slice(0, from.indexOf('role="meter"'));

    expect(said(above)).toContain(`${EXPLANATION} how to read a live card`);
  });

  it('links How to read a Live card to its section of the Guide', () => {
    expect(said(LINK.exec(liveMarkup([WAITING]))?.[1] ?? '')).toBe('how to read a live card');
  });

  it('is not there without a card', () => {
    const markup = liveMarkup([]);

    expect({ line: said(markup).includes('claude keeps what it has read'), link: said(markup).includes('how to read a live card') }).toEqual({ line: false, link: false });
  });
});

/** The headings of the screen: their text and where each starts. */
function headings(markup: string): { text: string; at: number }[] {
  return [...markup.matchAll(/<(h[1-6])\b[^>]*>([\s\S]*?)<\/\1>/g)].map((m) => ({ text: said(m[2] ?? ''), at: m.index ?? 0 }));
}

describe('the panel Across your sessions', () => {
  const states: { name: string; cards: Card[] }[] = [
    { name: 'with a card', cards: [WAITING] },
    { name: 'with no card', cards: [] },
  ];

  it.each(states)('is the last one of the screen $name', ({ cards }) => {
    expect(headings(withoutPopovers(liveMarkup(cards))).at(-1)?.text).toBe('across your sessions');
  });

  it.each(states)('holds the exposure sentence, then Check plan usage, $name', ({ cards }) => {
    const shown = withoutPopovers(liveMarkup(cards));
    const panel = said(shown.slice(headings(shown).at(-1)?.at ?? shown.length));
    const exposure = panel.search(/\bexposure\b|\bno warm sessions\b/);
    const button = panel.indexOf('check plan usage');

    expect({ exposure: exposure >= 0, after: button > exposure }).toEqual({ exposure: true, after: true });
  });

  it('leaves neither the exposure sentence nor Check plan usage above it', () => {
    const shown = withoutPopovers(liveMarkup([WAITING]));
    const before = said(shown.slice(0, headings(shown).at(-1)?.at ?? shown.length));

    expect(['a tools or plugin change now', 'check plan usage'].filter((words) => before.includes(words))).toEqual([]);
  });

  // The no-logs screen is told by the command it names, as liveNoLogs.test.ts reads it.
  it('is not there when no logs were found', () => {
    const sessions: SessionsResponse = { logDir: '/logs', found: false, sessions: [], totals: { cost: NO_MONEY, unpriced: 0, inputs: NO_INPUTS, rewrites: NO_REWRITES } };
    const text = said(
      renderSeeded(
        [
          [['live'], { ...liveResponse([]), found: false }],
          [['sessions'], sessions],
        ],
        createElement(Live),
        NOW,
      ),
    );

    expect({ noLogs: text.includes('cachewise --demo'), panel: text.includes('across your sessions') }).toEqual({ noLogs: true, panel: false });
  });
});

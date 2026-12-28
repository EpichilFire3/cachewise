import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sessionSentences, type Sentence } from '../core/sessionSentence';
import type { SessionView } from '../core/sessions';
import { SessionSentences } from '../ui/components/SessionSentences';
import { inMode, type Mode } from './chartTipsRig';
import { restoreStorage } from './displayModeRig';
import { elementsIn } from './fakePage';
import { assistant, compaction, HOUR, humanPrompt, SEC, T0, taskNotification, toolResult, type Usage } from './jsonl';
import { MIN, req, session, workingSession } from './replayFixtures';
import { SWITCHED_MODEL } from './rewriteTotalsFixtures';
import { popovers, textIn, withoutPopovers } from './screens';

// Spec e4-replay-and-session-pages Behaviour 25, 26 and 34, Failure 40, 41 and 44, over the pure function
// sessionSentences, worded by the component that draws its figures in the format of spec
// ui-declutter-and-cache-actions Behaviour 2, 3, 4, 6 and 10. PRICE (replayFixtures.ts) is $1 per million input, 5-minute write x1.25, read x0.1, verified:
// a rewritten token costs 1.15e-6 more. A request rewrites what the request before it cached, at most what it
// wrote; more than 5 minutes after a 5-minute write the cause is expiry. A break runs from the reply that ended a
// turn to the next typed prompt.

afterEach(() => {
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** The sentences as the page words them in Regular before any tooltip opens; the spaces that tags leave inside brackets and before a mark are dropped. */
const wordsOf = (sentences: Sentence[]): string =>
  sentences.length === 0
    ? ''
    : textIn(withoutPopovers(renderToStaticMarkup(createElement(SessionSentences, { sentences }))))
        .replace(/\(\s+/g, '(')
        .replace(/\s+([).,;:])/g, '$1');

const first = (view: SessionView): string => wordsOf(sessionSentences(view).slice(0, 1));

/** Every sentence after the first, lower case. */
const rest = (view: SessionView): string => wordsOf(sessionSentences(view).slice(1)).toLowerCase();

/** A request of another model, which has no price. */
const unpriced = (id: string, at: number, usage: Usage): string => assistant({ id, at, usage, model: SWITCHED_MODEL });

const write = (tokens: number): Usage => ({ write5m: tokens });

/** One expiry rewrite of 38,355 tokens; the reply is 8.5 minutes after the one before it, the break 7 minutes. */
const coldOnce = (): SessionView =>
  session([req('msg_1', T0, write(38_355), 'end_turn'), humanPrompt(T0 + 7 * MIN), req('msg_2', T0 + 8 * MIN + 30 * SEC, write(38_355), 'end_turn')]);

/** Rewrites of 40,000 after a 7-minute break, 50,000 after a 4-hour one and 30,000 after a 20-minute one. */
function coldThreeTimes(): SessionView {
  const afterSeven = T0 + 7 * MIN;
  const afterFour = afterSeven + 4 * HOUR;
  const afterTwenty = afterFour + 20 * MIN;
  return session([
    req('msg_1', T0, write(40_000), 'end_turn'),
    humanPrompt(afterSeven),
    req('msg_2', afterSeven, write(50_000), 'end_turn'),
    humanPrompt(afterFour),
    req('msg_3', afterFour, write(50_000), 'end_turn'),
    humanPrompt(afterTwenty),
    req('msg_4', afterTwenty, write(30_000), 'end_turn'),
  ]);
}

describe('the session sentence', () => {
  it('says a session with one expiry rewrite went cold once, after its break, with the tokens and their cost', () => {
    // 38,355 x 1.15e-6 = 0.0441. A length reads "7 min" (Behaviour 4).
    expect(first(coldOnce())).toBe('This session went cold once, after a 7 min break, and re-read 38K tokens from scratch (~$0.04 more).');
  });

  it('gives the count and total tokens of several expiry rewrites and the break before the largest', () => {
    expect(first(coldThreeTimes())).toBe('This session went cold 3 times, most expensively after a 4 h break, and re-read 120K tokens from scratch (~$0.14 more).');
  });

  it('names the break before the earliest of two equal rewrites', () => {
    const view = session([
      req('msg_1', T0, write(40_000), 'end_turn'),
      humanPrompt(T0 + 7 * MIN),
      req('msg_2', T0 + 7 * MIN, write(40_000), 'end_turn'),
      humanPrompt(T0 + 27 * MIN),
      req('msg_3', T0 + 27 * MIN, write(40_000), 'end_turn'),
    ]);

    expect(first(view)).toContain('went cold 2 times, most expensively after a 7 min break');
  });

  const never: { what: string; view: () => SessionView }[] = [
    { what: 'one request, its first write', view: () => session([req('msg_1', T0, write(40_000))]) },
    { what: 'a request that read the whole cache', view: () => session([req('msg_1', T0, write(40_000)), req('msg_2', T0 + MIN, { read: 40_000 })]) },
    { what: 'a rewrite of another cause', view: () => session([req('msg_1', T0, write(40_000)), req('msg_2', T0 + MIN, write(40_000))]) },
    {
      what: 'a subagent run that went cold',
      view: () => session([req('msg_1', T0, write(40_000))], [[req('msg_r1', T0 + MIN, write(30_000)), req('msg_r2', T0 + 8 * MIN, write(30_000))]]),
    },
  ];

  it.each(never)('says a session with $what never went cold after it started', ({ view }) => {
    expect(first(view())).toBe('This session never went cold after it started.');
  });

  it('gives no sentence for a session with no request', () => {
    expect(sessionSentences(session([humanPrompt(T0)]))).toEqual([]);
  });
});

describe('the gap the session sentence names', () => {
  const gaps: { what: string; lines: string[]; named: string }[] = [
    {
      what: 'a reply at the very end of the break',
      lines: [req('msg_1', T0, write(40_000), 'end_turn'), humanPrompt(T0 + 7 * MIN), req('msg_2', T0 + 7 * MIN, write(40_000))],
      named: 'after a 7 min break, and',
    },
    {
      what: 'a break a wakeup kept warm part of the way, by the length of the break',
      lines: [
        req('msg_1', T0, write(40_000), 'end_turn'),
        taskNotification(T0 + 4 * MIN - SEC, 'toolu_x'),
        req('msg_2', T0 + 4 * MIN, { read: 40_000 }, 'end_turn'),
        humanPrompt(T0 + 20 * MIN),
        req('msg_3', T0 + 20 * MIN + SEC, write(40_000)),
      ],
      named: 'after a 20 min break, and',
    },
    {
      what: 'a request inside a turn',
      lines: [req('msg_1', T0, write(40_000)), toolResult(T0 + 6 * MIN - SEC, 'toolu_1'), req('msg_2', T0 + 6 * MIN, write(40_000))],
      named: 'after a 6 min wait between requests, and',
    },
    {
      what: 'the second request after a break',
      lines: [
        req('msg_1', T0, write(40_000), 'end_turn'),
        humanPrompt(T0 + 2 * MIN),
        req('msg_2', T0 + 3 * MIN, { read: 40_000 }),
        toolResult(T0 + 9 * MIN - SEC, 'toolu_1'),
        req('msg_3', T0 + 9 * MIN, write(40_000)),
      ],
      named: 'after a 6 min wait between requests, and',
    },
    {
      what: 'a wakeup in an away gap that never ended',
      lines: [req('msg_1', T0, write(40_000), 'end_turn'), taskNotification(T0 + 6 * MIN - SEC, 'toolu_x'), req('msg_2', T0 + 6 * MIN, write(40_000), 'end_turn')],
      named: 'after a 6 min wait between requests, and',
    },
    {
      what: 'a wakeup in an away gap that ended later',
      lines: [
        req('msg_1', T0, write(40_000), 'end_turn'),
        taskNotification(T0 + 6 * MIN - SEC, 'toolu_x'),
        req('msg_2', T0 + 6 * MIN, write(40_000), 'end_turn'),
        humanPrompt(T0 + 30 * MIN),
      ],
      named: 'after a 6 min wait between requests, and',
    },
  ];

  it.each(gaps)('is "$named" for $what', ({ lines, named }) => {
    expect(first(session(lines))).toContain(`This session went cold once, ${named}`);
  });
});

describe('expiry rewrites with no price', () => {
  it('counts one with its tokens and says it has no price', () => {
    const text = first(session([unpriced('msg_1', T0, write(40_000)), unpriced('msg_2', T0 + 6 * MIN, write(40_000))]));

    expect({ cold: text.includes('went cold once'), tokens: text.includes('40K tokens'), noPrice: text.includes('no price'), dollars: text.includes('$') }).toEqual({
      cold: true,
      tokens: true,
      noPrice: true,
      dollars: false,
    });
  });

  // 40,000 priced tokens cost 40,000 x 1.15e-6 = 0.046 more; the 30,000 add nothing to it.
  it('gives all the tokens, the cost of the priced ones and how many have no price', () => {
    const text = first(session([req('msg_1', T0, write(40_000)), req('msg_2', T0 + 6 * MIN, write(40_000)), unpriced('msg_3', T0 + 12 * MIN, write(30_000))]));

    // The 30,000 without a price is tied to "no price" in the sentence; no wording is quoted, so within 60 characters either way.
    const unpricedTied = /\b30K[\s\S]{0,60}no price|no price[\s\S]{0,60}\b30K/.test(text);

    expect({ missing: ['went cold 2 times', '70K tokens', '~$0.05 more'].filter((part) => !text.includes(part)), unpricedTied }).toEqual({ missing: [], unpricedTied: true });
  });
});

describe('the sentences after the first', () => {
  it('are absent when there is no other rewrite and no subagent run', () => {
    expect(sessionSentences(coldOnce())).toHaveLength(1);
  });

  // The wording is not in the spec: the count and the plain name are.
  it('count the other rewrites with their plain name', () => {
    const view = session([
      req('msg_1', T0, write(40_000)),
      unpriced('msg_2', T0 + MIN, write(40_000)),
      req('msg_3', T0 + 2 * MIN, write(40_000)),
      unpriced('msg_4', T0 + 3 * MIN, write(40_000)),
    ]);

    const text = rest(view);

    expect({ name: text.includes('model changed'), count: /\b(?:3|three)\b/.test(text) }).toEqual({ name: true, count: true });
  });

  it('count one other rewrite in the singular', () => {
    const text = rest(session([req('msg_1', T0, write(40_000)), compaction(T0 + 30 * SEC), req('msg_2', T0 + MIN, write(30_000))]));

    expect({ name: text.includes('conversation compacted'), plural: /\b1 (?:times|rewrites|requests)\b/.test(text) }).toEqual({ name: true, plural: false });
  });

  it('count how often the subagent runs went cold', () => {
    const run = [0, 6, 12, 18].map((minutes) => req(`msg_r${minutes}`, T0 + minutes * MIN, write(30_000)));

    const text = rest(session([req('msg_1', T0, write(40_000))], [run]));

    expect({ said: /subagent[^.]*\bcold\b|\bcold\b[^.]*subagent/.test(text), count: /\b(?:3|three)\b/.test(text) }).toEqual({ said: true, count: true });
  });

  it('say nothing of a session that only worked on', () => {
    expect(rest(workingSession([MIN, 2 * MIN]))).toBe('');
  });
});

describe('the exact figures of a sentence', () => {
  // Figures are rounded only when shown. 120,000 x 1.15e-6 = 0.138, at a confirmed price.
  it('come with every figure', () => {
    const figures = sessionSentences(coldThreeTimes()).flatMap((sentence) => sentence.filter((part) => typeof part !== 'string'));

    const dollars = expect.closeTo(0.138, 6) as unknown;
    expect(figures).toEqual([{ count: 120_000 }, { cost: { point: dollars, low: dollars, high: dollars } }]);
  });

  // The price is confirmed, so the cost has no range and no tooltip (Failure 4 of ui-declutter-and-cache-actions).
  const shown: { mode: Mode; where: string; tooltips: string[]; count: string }[] = [
    { mode: 'regular', where: 'in popovers', tooltips: ['120,000 tokens.'], count: '120K tokens' },
    { mode: 'accessible', where: 'on the page', tooltips: [], count: '120,000 tokens' },
  ];

  it.each(shown)('are shown $where in $mode', async ({ mode, tooltips, count }) => {
    const sentences = sessionSentences(coldThreeTimes());

    const markup = await inMode(
      mode,
      async () => {
        const { createElement: create } = await import('react');
        const { SessionSentences: Loaded } = await import('../ui/components/SessionSentences');
        return create(Loaded, { sentences });
      },
      (page) => page.markup(),
    );

    expect({ tooltips: popovers(markup), printed: textIn(withoutPopovers(markup)).includes(count) }).toEqual({ tooltips, printed: true });
  });

  it('are never in a list inside a paragraph in Accessible', async () => {
    const sentences = sessionSentences(coldThreeTimes());

    const found = await inMode(
      'accessible',
      async () => {
        const { createElement: create } = await import('react');
        const { SessionSentences: Loaded } = await import('../ui/components/SessionSentences');
        return create(Loaded, { sentences });
      },
      (page) => {
        const paragraphs = elementsIn(page.root).filter((e) => e.nodeName === 'P');
        return { paragraphs: paragraphs.length > 0, lists: paragraphs.flatMap(elementsIn).filter((e) => ['DL', 'UL', 'OL'].includes(e.nodeName)).length };
      },
    );

    expect(found).toEqual({ paragraphs: true, lists: 0 });
  });
});

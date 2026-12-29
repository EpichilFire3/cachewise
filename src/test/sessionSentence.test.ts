import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SessionView } from '../core/sessions';
import type { SessionDetailResponse } from '../server/app';
import { inMode, type Mode } from './chartTipsRig';
import { restoreStorage } from './displayModeRig';
import { assistant, compaction, HOUR, humanPrompt, SEC, T0, taskNotification, toolResult, type Usage } from './jsonl';
import { MIN, req, session } from './replayFixtures';
import { SWITCHED_MODEL } from './rewriteTotalsFixtures';
import { popovers } from './screens';
import { topText, unlabelled, viewMarkup } from './sessionPageRig';
import { said } from './statementText';
import { sessionsResponse } from './themeScreens';

// Spec ui-declutter-and-cache-actions Behaviour 51 and Failure 15: the lead of a session's page, four labelled values
// (Re-reads, Costliest break, Tokens re-read, Extra cost), which took the place of the session's sentence. A re-read is a
// request that re-read the conversation, whatever the cause; a session's first request is not one (Behaviour 52).
// PRICE (replayFixtures.ts) is $1 per million input, 5-minute write x1.25, read x0.1, verified: a re-read token costs
// 1.15e-6 more. A request re-reads what the request before it cached, at most what it wrote. A break runs from the reply
// that ended a turn to the next typed prompt. Text is lower case, so "38k" is 38K.

afterEach(() => {
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** A request of another model, which has no price. */
const unpriced = (id: string, at: number, usage: Usage): string => assistant({ id, at, usage, model: SWITCHED_MODEL });

const write = (tokens: number): Usage => ({ write5m: tokens });

/** A length of time beside the label Costliest break, on either side of it. */
const BREAK_VALUE = /costliest break:? \d[\d.]* ?(?:s|min|h|days?)\b|\d ?(?:s|min|h|days?) costliest break\b/;

/** One re-read of 38,355 tokens; the reply is 8.5 minutes after the one before it, the break 7 minutes. */
const coldOnce = (): SessionView =>
  session([req('msg_1', T0, write(38_355), 'end_turn'), humanPrompt(T0 + 7 * MIN), req('msg_2', T0 + 8 * MIN + 30 * SEC, write(38_355), 'end_turn')]);

/** Re-reads of 40,000 after a 7-minute break, 50,000 after a 4-hour one and 30,000 after a 20-minute one. */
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

describe("the lead of a session's page", () => {
  const leads: { what: string; view: () => SessionView; values: Record<string, string> }[] = [
    // 38,355 x 1.15e-6 = 0.0441.
    { what: 'one re-read after a break', view: coldOnce, values: { 're-reads': '1', 'costliest break': '7 min', 'tokens re-read': '38k', 'extra cost': '~$0.04' } },
    // 120,000 x 1.15e-6 = 0.138; the dearest of the three followed the 4-hour break.
    { what: 'three re-reads after three breaks', view: coldThreeTimes, values: { 're-reads': '3', 'costliest break': '4 h', 'tokens re-read': '120k', 'extra cost': '~$0.14' } },
    // 30,000 x 1.15e-6 = 0.0345.
    {
      what: 'a re-read after a compaction',
      view: () => session([req('msg_1', T0, write(40_000)), compaction(T0 + 30 * SEC), req('msg_2', T0 + MIN, write(30_000))]),
      values: { 're-reads': '1', 'tokens re-read': '30k', 'extra cost': '~$0.03' },
    },
    // 40,000 x 1.15e-6 = 0.046, inside the cache window and on one model.
    {
      what: 'a re-read whose cause is not found',
      view: () => session([req('msg_1', T0, write(40_000)), req('msg_2', T0 + MIN, write(40_000))]),
      values: { 're-reads': '1', 'tokens re-read': '40k', 'extra cost': '~$0.05' },
    },
  ];

  it.each(leads)('gives the labelled values of a session with $what', ({ view, values }) => {
    expect(unlabelled(viewMarkup(view()), values)).toEqual([]);
  });

  // Failure 15: "its lead shows "0" for Re-reads and Tokens re-read and no Costliest break value".
  const never: { what: string; view: () => SessionView }[] = [
    { what: 'one request, its first write', view: () => session([req('msg_1', T0, write(40_000))]) },
    { what: 'a request that read the whole cache', view: () => session([req('msg_1', T0, write(40_000)), req('msg_2', T0 + MIN, { read: 40_000 })]) },
  ];

  it.each(never)('shows 0 re-reads, 0 tokens re-read and no costliest break for a session with $what', ({ view }) => {
    const markup = viewMarkup(view());

    expect({ missing: unlabelled(markup, { 're-reads': '0', 'tokens re-read': '0' }), named: BREAK_VALUE.test(topText(markup)) }).toEqual({ missing: [], named: false });
  });
});

describe('the costliest break', () => {
  const breaks: { what: string; lines: string[]; length: string }[] = [
    {
      what: 'a reply at the very end of the break',
      lines: [req('msg_1', T0, write(40_000), 'end_turn'), humanPrompt(T0 + 7 * MIN), req('msg_2', T0 + 7 * MIN, write(40_000))],
      length: '7 min',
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
      length: '20 min',
    },
  ];

  it.each(breaks)('is $length for $what', ({ lines, length }) => {
    expect(unlabelled(viewMarkup(session(lines)), { 're-reads': '1', 'costliest break': length })).toEqual([]);
  });

  // A wait that is no break: inside a turn, or an away gap that no request ended.
  const waits: { what: string; lines: string[] }[] = [
    {
      what: 'a request inside a turn',
      lines: [req('msg_1', T0, write(40_000)), toolResult(T0 + 6 * MIN - SEC, 'toolu_1'), req('msg_2', T0 + 6 * MIN, write(40_000))],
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
    },
    {
      what: 'a wakeup in an away gap that never ended',
      lines: [req('msg_1', T0, write(40_000), 'end_turn'), taskNotification(T0 + 6 * MIN - SEC, 'toolu_x'), req('msg_2', T0 + 6 * MIN, write(40_000), 'end_turn')],
    },
  ];

  it.each(waits)('names no break when the only re-read is $what', ({ lines }) => {
    const markup = viewMarkup(session(lines));

    expect({ missing: unlabelled(markup, { 're-reads': '1' }), named: BREAK_VALUE.test(topText(markup)) }).toEqual({ missing: [], named: false });
  });
});

describe('re-reads with no price', () => {
  it('gives their count and tokens, and no price as the extra cost', () => {
    const view = session([unpriced('msg_1', T0, write(40_000)), unpriced('msg_2', T0 + 6 * MIN, write(40_000))]);

    const markup = viewMarkup(view);

    expect({ missing: unlabelled(markup, { 're-reads': '1', 'tokens re-read': '40k', 'extra cost': 'no price' }), dollars: topText(markup).includes('$') }).toEqual({ missing: [], dollars: false });
  });

  // 40,000 priced tokens cost 40,000 x 1.15e-6 = 0.046 more; the other re-reads add nothing to it.
  const mixed: { what: string; lines: string[]; values: Record<string, string> }[] = [
    {
      what: 'one priced and one not',
      lines: [req('msg_1', T0, write(40_000)), req('msg_2', T0 + 6 * MIN, write(40_000)), unpriced('msg_3', T0 + 12 * MIN, write(30_000))],
      values: { 're-reads': '2', 'tokens re-read': '70k', 'extra cost': '~$0.05' },
    },
    {
      what: 'three model changes, one of them to the priced model',
      lines: [req('msg_1', T0, write(40_000)), unpriced('msg_2', T0 + MIN, write(40_000)), req('msg_3', T0 + 2 * MIN, write(40_000)), unpriced('msg_4', T0 + 3 * MIN, write(40_000))],
      values: { 're-reads': '3', 'tokens re-read': '120k', 'extra cost': '~$0.05' },
    },
  ];

  it.each(mixed)('counts all the re-reads and their tokens beside the cost of the priced ones, $what', ({ lines, values }) => {
    expect(unlabelled(viewMarkup(session(lines)), values)).toEqual([]);
  });
});

describe('the exact count behind Tokens re-read', () => {
  /** The session's page in the mode, as markup. */
  function pageIn(mode: Mode): Promise<string> {
    const view = coldThreeTimes();
    const detail: SessionDetailResponse = { ...view, notifies: [] };
    return inMode(mode, async () => createElement((await import('../ui/screens/SessionDetail')).SessionDetail, { id: view.id }), (page) => page.markup(), [
      [['sessions'], sessionsResponse()],
      [['sessions', view.id], detail],
    ]);
  }

  it('is in a tooltip in Regular', async () => {
    expect(popovers(await pageIn('regular'))).toContainEqual(expect.stringMatching(/^120,000 tokens\./));
  });

  it('is printed in Accessible', async () => {
    expect(said(await pageIn('accessible'))).toMatch(/(?<![\d,])120,000(?![\d,])/);
  });
});

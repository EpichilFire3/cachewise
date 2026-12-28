import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildLiveCards, type Gate, type LiveCard as Card } from '../core/live';
import type { RunTask } from '../core/sessions';
import type { StatusLineReport } from '../core/statusLine';
import { LiveCard } from '../ui/components/LiveCard';
import { withClass } from './continueFixtures';
import { HOUR, humanPrompt, SEC, T0 } from './jsonl';
import { ctxAt, liveReq, liveSession, textOf, WAKE_1H, WAKE_5M } from './liveFixtures';
import { MIN, times } from './replayFixtures';
import { renderSeeded, withoutPopovers } from './screens';
import { said } from './statementText';
import { elementAt, firstOpenTag } from './theme';

// Spec e6-live-card Behaviour 1, 6, 7, 11 to 14 and 16 and Failure 32 (ticket #81): what a Live card draws in Regular,
// where, and what its Details fold holds. The session's last request is at LAST (10:50 UTC) with 100,000 input-side
// tokens written for 1 hour, so its window ends at 11:50; at NOW its countdown reads 58:00. One subagent run wrote
// 5-minute cache at 10:00 and is cold, the other at 10:49:30 and is warm. Text is lower case.

beforeEach(() => {
  vi.stubEnv('TZ', 'UTC');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

const LAST = T0 + 50 * MIN;
const NOW = LAST + 2 * MIN;
const EXPIRY = LAST + HOUR;
const COLD_NOW = EXPIRY + MIN;

// Behaviour 14: the cold runs show as today's folded line "N subagent runs cold"; with one cold run, N is 1.
const COLD_LINE = '1 subagent run';
const WARM_RUN = 'index the docs';
const TASKS: Record<string, RunTask> = {
  'agent-0': { description: 'Read the old logs', agentType: 'explorer' },
  'agent-1': { description: 'Index the docs', agentType: 'explorer' },
};

const HISTORY = times(30, 10 * HOUR);
const THIRTY: Gate = { history: HISTORY, closed: HISTORY.length };

function cardOf(stop: string, now: number, patch: Partial<Card> = {}, after: string[] = [], model?: string): Card {
  const view = liveSession([humanPrompt(T0 - SEC), liveReq('msg_1', LAST, WAKE_1H, stop, model), ...after], 'sess-1', [
    [liveReq('msg_a', T0, WAKE_5M, 'end_turn')],
    [liveReq('msg_b', LAST - 30 * SEC, WAKE_5M, 'end_turn')],
  ]);
  const [card] = buildLiveCards([view], { 'sess-1': now - MIN }, ctxAt(now, THIRTY));
  if (card === undefined) throw new Error('the fixture session is not live');
  return { ...card, runs: card.runs.map((run) => ({ ...run, task: TASKS[run.id] ?? null })), ...patch };
}

const render = (card: Card, now: number): string => renderSeeded([], createElement(LiveCard, { card }), now);

/** A status line report that agrees with the card: warm, 1-hour, the same expiry. */
function report(patch: Partial<StatusLineReport> = {}): StatusLineReport {
  return {
    ttl: '1h',
    warm: true,
    expiresAt: EXPIRY,
    requests: 12,
    misses: 3,
    lastMissAt: LAST + 30 * SEC,
    lastMissCause: 'tools_changed',
    missCauses: [{ cause: 'tools_changed', count: 3 }],
    at: LAST + MIN,
    ...patch,
  };
}

interface Split {
  /** How many folds the card has. */
  folds: number;
  label: string;
  closed: boolean;
  inside: string;
  outside: string;
}

/** The card's text inside its fold and outside it, popovers left out. */
function splitAtFold(markup: string): Split {
  const shown = withoutPopovers(markup);
  const at = shown.search(/<details\b/);
  if (at < 0) throw new Error('the card has no fold');
  const fold = elementAt(shown, at);
  return {
    folds: [...shown.matchAll(/<details\b/g)].length,
    label: said(/<summary\b[^>]*>([\s\S]*?)<\/summary>/.exec(fold)?.[1] ?? ''),
    closed: !/\sopen(?=[\s=>])/.test(firstOpenTag(fold)),
    inside: said(fold),
    outside: said(`${shown.slice(0, at)} ${shown.slice(at + fold.length)}`),
  };
}

/** Where each text stands, and whether all are there in the order given. */
function inOrder(text: string, marks: string[]): { missing: string[]; ordered: boolean } {
  const at = marks.map((mark) => text.indexOf(mark));
  return { missing: marks.filter((_, i) => at[i] === -1), ordered: at.every((p, i) => i === 0 || p > (at[i - 1] ?? -1)) };
}

const IN_ORDER = { missing: [], ordered: true };

describe('the lead on a card', () => {
  const COST = '100,000 tokens (about $0.60 at api prices) from scratch.';
  const rows: { name: string; stop: string; now: number; text: string }[] = [
    { name: 'working', stop: 'tool_use', now: NOW, text: 'claude is working. nothing to do: each request it sends keeps the cache warm.' },
    { name: 'waiting and warm', stop: 'end_turn', now: NOW, text: `reply by 11:50 to stay warm. after that the next message reads ${COST}` },
    { name: 'cold with the turn ended', stop: 'end_turn', now: COLD_NOW, text: `went cold at 11:50. the next message reads ${COST}` },
    { name: 'cold with the turn not ended', stop: 'tool_use', now: COLD_NOW, text: `went cold at 11:50. claude's next request reads ${COST}` },
  ];

  it.each(rows)('is drawn once on a card that is $name', ({ stop, now, text }) => {
    expect(said(render(cardOf(stop, now), now)).split(text).length - 1).toBe(1);
  });

  // Behaviour 7: in Regular the working is in the popover of the figure, the sentence's only one.
  it('carries the working of its cost in the popover of the figure', () => {
    const markup = render(cardOf('end_turn', NOW), NOW).toLowerCase();
    const sentence = /after that the next message reads([\s\S]*?)from scratch/.exec(withoutPopovers(markup))?.[1] ?? '';
    const ids = [...sentence.matchAll(/\spopovertarget="([^"]*)"/g)].map((m) => m[1] ?? '');
    const working = ids.map((id) => textOf(elementAt(markup, markup.lastIndexOf('<', markup.indexOf(` id="${id}"`))))).join(' ');
    const facts: { fact: string; marker: RegExp }[] = [
      { fact: 'the token count', marker: /100,?000/ },
      { fact: 'the write price of the 1-hour window', marker: /(?=.*\bwrit)(?=.*\b1(?:-hour| hour|h)\b)/ },
      { fact: 'output tokens left out', marker: /\boutput\b/ },
      // $3 per million input, or $6 per million written for 1 hour; how a price is written is not specified.
      { fact: "the model's prices", marker: /(?<![\d.,])\$?[36](?:\.00)?(?![\d.,]*\d)/ },
    ];

    expect({ popovers: ids.length, missing: facts.filter(({ marker }) => !marker.test(working)).map(({ fact }) => fact) }).toEqual({ popovers: 1, missing: [] });
  });
});

describe('the state chip', () => {
  // Behaviour 6: the chip too reads as working once a prompt was sent. Ticket #94, spec L1 Behaviour 1: its word is
  // one of Working, Warm and Cold.
  it('reads Working after a prompt was sent to an ended turn', () => {
    const markup = render(cardOf('end_turn', NOW, {}, [humanPrompt(LAST + 30 * SEC)]), NOW);

    const [chip] = withClass(markup, 'badge').map(said).filter((text) => ['working', 'warm', 'cold'].includes(text));

    expect(chip).toBe('working');
  });
});

describe('the source of the advice on a card', () => {
  const rows: { name: string; stop: string; now: number; model?: string }[] = [
    { name: 'working', stop: 'tool_use', now: NOW },
    { name: 'cold', stop: 'end_turn', now: COLD_NOW },
    { name: 'waiting with a model that has no price', stop: 'end_turn', now: NOW, model: 'model-none' },
  ];

  it.each(rows)('is not drawn on a card that is $name', ({ stop, now, model }) => {
    const text = said(render(cardOf(stop, now, {}, [], model), now));

    expect(['going by your history', 'from prices, not yet'].filter((words) => text.includes(words))).toEqual([]);
  });
});

describe('the order of a card', () => {
  // Behaviour 12. The history sentence is the one of 30 breaks of 10 hours.
  it('runs from the name to the details', () => {
    const shown = withoutPopovers(render(cardOf('end_turn', NOW), NOW)).toLowerCase();
    const name = shown.slice(shown.search(/<h[1-6]\b/));

    expect(inOrder(name, ['proj-a', 'reply by 11:50', 'going by your history', 'role="meter"', '58:00', WARM_RUN, '<details'])).toEqual(IN_ORDER);
  });

  // Behaviour 13. A minute past the end of the window, a countdown would read 0:00 or -1:00.
  it('shows no countdown on a cold card', () => {
    const text = said(render(cardOf('end_turn', COLD_NOW), COLD_NOW));

    expect(text).not.toMatch(/(?<![\d:])-?0?[01]:\d{2}(?![\d:])/);
  });
});

describe('the Details fold', () => {
  it('is one closed fold labelled Details', () => {
    const { folds, label, closed } = splitAtFold(render(cardOf('end_turn', NOW), NOW));

    expect({ folds, label, closed }).toEqual({ folds: 1, label: 'details', closed: true });
  });

  it('holds the wake cost, the switch figure, the agreeing reading and the cold run, in that order', () => {
    const { inside } = splitAtFold(render(cardOf('end_turn', NOW, { statusLine: report() }), NOW));

    expect(inOrder(inside, ['wake cost now', 'switching model here now', 'claude code says', '3 misses', COLD_LINE])).toEqual(IN_ORDER);
  });

  it('leaves none of them outside', () => {
    const { outside } = splitAtFold(render(cardOf('end_turn', NOW, { statusLine: report() }), NOW));

    expect(['wake cost now', 'switching model here now', 'claude code says', '3 misses', COLD_LINE].filter((words) => outside.includes(words))).toEqual([]);
  });

  it('holds no subagent run that is still warm', () => {
    const { inside } = splitAtFold(render(cardOf('end_turn', NOW), NOW));

    expect(inside).not.toContain(WARM_RUN);
  });

  // Behaviour 14: the switch figure is only on a card that is not cold; the wake cost stays.
  it('holds the wake cost and no switch figure on a cold card', () => {
    const { inside } = splitAtFold(render(cardOf('end_turn', COLD_NOW), COLD_NOW));

    expect({ wake: inside.includes('wake cost now'), switching: inside.includes('switching model here now') }).toEqual({ wake: true, switching: false });
  });

  // Failure 32.
  it('says there is no price given a model with none', () => {
    const { inside } = splitAtFold(render(cardOf('end_turn', NOW, {}, [], 'model-none'), NOW));

    expect(inside).toContain('no price');
  });
});

describe("a reading that differs from cachewise's", () => {
  const PARTS = ['claude code says', '3 misses', "differs from cachewise's reading"];
  const differing = (): string => render(cardOf('end_turn', NOW, { statusLine: report({ ttl: '5m' }) }), NOW);

  // Behaviour 16: "on the card under the time row".
  it('shows outside the details, under the countdown', () => {
    const { outside } = splitAtFold(differing());

    expect({ missing: PARTS.filter((part) => !outside.includes(part)), under: outside.indexOf('claude code says') > outside.indexOf('58:00') }).toEqual({ missing: [], under: true });
  });

  it('is not in the details', () => {
    const { inside } = splitAtFold(differing());

    expect(PARTS.filter((part) => inside.includes(part))).toEqual([]);
  });
});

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
import { said, tableHeaded } from './statementText';
import { elementAt, firstOpenTag } from './theme';

// Spec Behaviour 35, 36 and 39 (ticket #98): what a Live card draws in Regular, where, and what its Cost breakdown
// holds. The session's last request is at LAST (10:50 UTC) with 100,000 input-side tokens written for 1 hour, so its
// window ends at 11:50; at NOW its countdown reads 58:00. One helper run wrote 5-minute cache at 10:00 and is cold, the
// other at 10:49:30 and is warm. Text is lower case.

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

const COLD_RUN = 'read the old logs';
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

describe('the sentence on a card', () => {
  const COST = '100k tokens (~$0.60).';
  const rows: { name: string; stop: string; now: number; text: string }[] = [
    { name: 'working', stop: 'tool_use', now: NOW, text: 'claude is working. nothing to do.' },
    { name: 'waiting and warm', stop: 'end_turn', now: NOW, text: `warm until 11:50. a late reply re-reads ${COST}` },
    { name: 'cold with the turn ended', stop: 'end_turn', now: COLD_NOW, text: `cold since 11:50. the next message re-reads ${COST}` },
    { name: 'cold with the turn not ended', stop: 'tool_use', now: COLD_NOW, text: `cold since 11:50. the next message re-reads ${COST}` },
  ];

  it.each(rows)('is drawn once on a card that is $name', ({ stop, now, text }) => {
    expect(said(render(cardOf(stop, now), now)).split(text).length - 1).toBe(1);
  });

  // Spec ui-declutter Behaviour 6 and 7 and Failure 4 (ticket #93): the figure is the sentence's only trigger, described by
  // its tooltip, which at a confirmed price holds the exact token count and nothing else.
  it('holds the exact count of its cost, and nothing else, in the tooltip of the figure', () => {
    const markup = render(cardOf('end_turn', NOW), NOW).toLowerCase();
    const sentence = /a late reply re-reads([\s\S]*?)0\.60/.exec(withoutPopovers(markup))?.[1] ?? '';
    const ids = [...sentence.matchAll(/\saria-describedby="([^"]*)"/g)].map((m) => m[1] ?? '');
    const tooltips = ids.map((id) => textOf(elementAt(markup, markup.lastIndexOf('<', markup.indexOf(` id="${id}"`)))).trim());

    expect(tooltips).toEqual(['100,000 tokens.']);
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

// Behaviour 36: "The card has no sentence about the person's history of breaks." The gate holds 30 breaks of 10 hours.
describe('the history of breaks on a card', () => {
  const rows: { name: string; stop: string; now: number; model?: string }[] = [
    { name: 'waiting and warm', stop: 'end_turn', now: NOW },
    { name: 'working', stop: 'tool_use', now: NOW },
    { name: 'cold', stop: 'end_turn', now: COLD_NOW },
    { name: 'waiting with a model that has no price', stop: 'end_turn', now: NOW, model: 'model-none' },
  ];

  it.each(rows)('is not drawn on a card that is $name', ({ stop, now, model }) => {
    const text = said(render(cardOf(stop, now, {}, [], model), now));

    expect(text.match(/\bbreaks?\b|\byour history\b/g) ?? []).toEqual([]);
  });
});

describe('the order of a card', () => {
  // Behaviour 35: the name, the row of chips with the countdown, then the meter with the label of its window. The meter
  // has no words of its own, so a mark stands in the text where it starts.
  it('runs from the name to the label of the meter', () => {
    const shown = render(cardOf('end_turn', NOW, { title: 'Juliet' }), NOW).replace(/<[a-zA-Z][\w-]*\b[^>]*\srole="meter"/g, (tag) => `[meter] ${tag}`);

    expect(inOrder(said(shown), ['juliet', 'proj-a', 'warm', '58:00', '[meter]', '1 h'])).toEqual(IN_ORDER);
  });

  // Behaviour 13. A minute past the end of the window, a countdown would read 0:00 or -1:00.
  it('shows no countdown on a cold card', () => {
    const text = said(render(cardOf('end_turn', COLD_NOW), COLD_NOW));

    expect(text).not.toMatch(/(?<![\d:])-?0?[01]:\d{2}(?![\d:])/);
  });
});

/** The headings of the cost table and the first cell of each of its rows. */
function costTable(markup: string): { headings: string[]; when: string[] } {
  const { headings, rows } = tableHeaded(markup, /^when$/);
  return { headings, when: rows.map((row) => row[0] ?? '') };
}

describe('the Cost breakdown', () => {
  it('is one closed fold labelled Cost breakdown', () => {
    const { folds, label, closed } = splitAtFold(render(cardOf('end_turn', NOW), NOW));

    expect({ folds, label, closed }).toEqual({ folds: 1, label: 'cost breakdown', closed: true });
  });

  // Behaviour 9 and 39: the reading agrees, so it has no row.
  it('holds the three rows of a warm card, with no row for a reading that agrees', () => {
    expect(costTable(render(cardOf('end_turn', NOW, { statusLine: report() }), NOW))).toEqual({
      headings: ['when', 'tokens', 'cost'],
      when: ['reply now', 'reply after 11:50', 'switch model now'],
    });
  });

  it('leaves none of its rows outside', () => {
    const { inside, outside } = splitAtFold(render(cardOf('end_turn', NOW, { statusLine: report() }), NOW));
    const parts = ['reply now', 'reply after', 'switch model now', COLD_RUN, WARM_RUN];

    expect({ missing: parts.filter((words) => !inside.includes(words)), outside: parts.filter((words) => outside.includes(words)) }).toEqual({ missing: [], outside: [] });
  });

  // Behaviour 39: "the columns Helper, Tokens and Cache (the time left, or Cold)". The form of the time left is not quoted.
  it('holds the helper runs in a second table, the warm one with a time and the cold one reading Cold', () => {
    const { headings, rows } = tableHeaded(render(cardOf('end_turn', NOW), NOW), /^helper$/);
    const cacheOf = (name: string): string => rows.find((row) => (row[0] ?? '').includes(name))?.at(-1) ?? '';

    expect({ headings, count: rows.length, cold: cacheOf(COLD_RUN), warm: /\d/.test(cacheOf(WARM_RUN)) }).toEqual({
      headings: ['helper', 'tokens', 'cache'],
      count: 2,
      cold: 'cold',
      warm: true,
    });
  });

  it('holds the one row Reply now on a cold card', () => {
    expect(costTable(render(cardOf('end_turn', COLD_NOW), COLD_NOW)).when).toEqual(['reply now']);
  });

  // Failure 32.
  it('says there is no price given a model with none', () => {
    const { inside } = splitAtFold(render(cardOf('end_turn', NOW, {}, [], 'model-none'), NOW));

    expect(inside).toContain('no price');
  });
});

describe("a reading that differs from cachewise's", () => {
  const differing = (): string => render(cardOf('end_turn', NOW, { statusLine: report({ ttl: '5m' }) }), NOW);

  // Behaviour 39: 'A row "Claude Code says" is added only when Claude Code's own reading differs from cachewise's.'
  it('adds one row to the cost table', () => {
    expect(costTable(differing()).when.filter((when) => when.startsWith('claude code says'))).toHaveLength(1);
  });

  it('is not outside the Cost breakdown', () => {
    expect(splitAtFold(differing()).outside).not.toContain('claude code says');
  });
});

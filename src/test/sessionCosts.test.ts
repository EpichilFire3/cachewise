import { describe, expect, it } from 'vitest';
import type { ModelPrice, PriceFile, Window } from '../core/pricing';
import { buildSession, type RequestView, type SessionView } from '../core/sessions';
import { parseTranscript } from '../core/transcript';
import { assistant, compaction, jsonl, SEC, T0, type Usage } from './jsonl';

// Cost-dependent criteria go through buildSession with an explicit price file (Ruling 3).

const M = 1_000_000;

const VERIFIED: ModelPrice = {
  inputPerM: 1,
  outputPerM: 5,
  write5mMult: 1.25,
  write1hMult: 2,
  readMult: 0.1,
  checked: '2026-11-30',
  verified: true,
};

const UNVERIFIED: ModelPrice = {
  inputPerM: 4,
  outputPerM: 20,
  write5mMult: 1.25,
  write1hMult: 2,
  readMult: 0.1,
  checked: '2026-10-15',
  verified: false,
};

const PRICES: PriceFile = { 'model-v': VERIFIED, 'model-u': UNVERIFIED };

function req(id: string, at: number, usage: Usage, model = 'model-v'): string {
  return assistant({ id, at, model, usage });
}

function build(lines: string[], subagents: string[][] = [], prices: PriceFile = PRICES): SessionView {
  return buildSession(
    'sess-1',
    'proj-a',
    parseTranscript(jsonl(...lines)),
    subagents.map((runLines, i) => ({ id: `agent-${i}`, parsed: parseTranscript(jsonl(...runLines)) })),
    prices,
  ).view;
}

function allRequests(view: SessionView): RequestView[] {
  return [...view.timelines].sort((a, b) => a.segment - b.segment).flatMap((t) => t.requests);
}

function lastRequest(view: SessionView): RequestView | undefined {
  const requests = allRequests(view);
  return requests[requests.length - 1];
}

describe('buildSession costs', () => {
  it('costs a repeated message id once in the session cost', () => {
    const view = build([
      req('msg_A', T0, { input: M }),
      req('msg_A', T0, { input: M }),
      req('msg_A', T0, { input: M }),
      req('msg_B', T0 + 5 * SEC, { input: M }),
      req('msg_B', T0 + 5 * SEC, { input: M }),
    ]);

    expect(view.cost.point).toBeCloseTo(2, 9);
  });

  it('rolls every subagent run cost into the session actual cost', () => {
    const view = build([req('msg_s', T0, { input: M })], [[req('msg_a', T0 + SEC, { input: 2 * M })], [req('msg_b', T0 + 2 * SEC, { input: 3 * M })]]);

    expect(view.cost.point).toBeCloseTo(6, 9);
  });

  it('gives each subagent run its own cost', () => {
    const view = build([req('msg_s', T0, { input: M })], [[req('msg_a', T0 + SEC, { input: 2 * M })], [req('msg_b', T0 + 2 * SEC, { input: 3 * M })]]);

    expect(view.subagents.map((run) => run.cost.point).sort((a, b) => a - b)).toEqual([expect.closeTo(2, 9), expect.closeTo(3, 9)]);
  });

  it('shows a request priced from an unverified entry as a band from 0.8x to 1.25x', () => {
    const view = build([req('msg_1', T0, { input: M }, 'model-u')]);

    expect(lastRequest(view)?.cost).toEqual({ point: expect.closeTo(4, 9), low: expect.closeTo(3.2, 9), high: expect.closeTo(5, 9) });
  });

  const mixed = [req('msg_1', T0, { input: M }, 'model-v'), req('msg_2', T0 + 10 * SEC, { input: M }, 'model-missing')];

  it('gives a request whose model has no price entry no cost', () => {
    const view = build(mixed);

    expect(allRequests(view).find((r) => r.model === 'model-missing')?.cost).toBeNull();
  });

  it('leaves an unpriced request out of the session cost', () => {
    const view = build(mixed);

    expect(view.cost.point).toBeCloseTo(1, 9);
  });

  it('counts the unpriced requests of the session', () => {
    const view = build(mixed);

    expect(view.unpriced).toBe(1);
  });

  it('carries the prices of the models the session used for the hover', () => {
    const view = build([req('msg_1', T0, { input: M }, 'model-v')]);

    expect(view.prices).toEqual({ 'model-v': VERIFIED });
  });

  it('carries the token counts of each request for the hover', () => {
    const view = build([req('msg_1', T0, { input: 10, read: 20, write5m: 30, write1h: 40, output: 50 })]);

    expect(lastRequest(view)?.tokens).toEqual({ input: 10, read: 20, write5m: 30, write1h: 40, writeUnsplit: 0, output: 50 });
  });
});

describe('buildSession request window', () => {
  // Spec Behaviour 9: the window is the TTL of the request's cache writes; both -> the shorter;
  // none -> the latest earlier writing request on its timeline, else 1 hour.
  const windowRows: { name: string; lines: string[]; window: Window }[] = [
    { name: 'wrote 5-minute cache only', lines: [req('msg_1', T0, { write5m: 100 })], window: '5m' },
    { name: 'wrote 1-hour cache only', lines: [req('msg_1', T0, { write1h: 100 })], window: '1h' },
    { name: 'wrote both 5-minute and 1-hour cache', lines: [req('msg_1', T0, { write5m: 100, write1h: 100 })], window: '5m' },
    {
      name: 'wrote nothing after a 5-minute writer',
      lines: [req('msg_1', T0, { write5m: 100 }), req('msg_2', T0 + 10 * SEC, { read: 100 })],
      window: '5m',
    },
    {
      name: 'wrote nothing after a 1-hour writer',
      lines: [req('msg_1', T0, { write1h: 100 }), req('msg_2', T0 + 10 * SEC, { read: 100 })],
      window: '1h',
    },
    {
      name: 'wrote nothing after a 1-hour writer and then a later 5-minute writer',
      lines: [req('msg_1', T0, { write1h: 100 }), req('msg_2', T0 + 10 * SEC, { write5m: 100 }), req('msg_3', T0 + 20 * SEC, { read: 100 })],
      window: '5m',
    },
    { name: 'wrote nothing with no earlier writer', lines: [req('msg_1', T0, { input: 100 })], window: '1h' },
    {
      name: 'wrote nothing with a 5-minute writer only before a compaction',
      lines: [req('msg_1', T0, { write5m: 100 }), compaction(T0 + 5 * SEC), req('msg_2', T0 + 10 * SEC, { input: 100 })],
      window: '1h',
    },
  ];

  it.each(windowRows)('takes the window $window for a request that $name', ({ lines, window }) => {
    const view = build(lines);

    expect(lastRequest(view)?.window).toBe(window);
  });

  // Spec Failure 43: writes with no TTL split are priced at the fallback window.
  const unsplitRows: { name: string; lines: string[]; point: number }[] = [
    {
      name: 'after a request that wrote 5-minute cache',
      lines: [req('msg_1', T0, { write5m: M }), req('msg_2', T0 + 10 * SEC, { unsplit: M })],
      point: 1.25,
    },
    { name: 'with no earlier writing request', lines: [req('msg_1', T0, { unsplit: M })], point: 2 },
  ];

  it.each(unsplitRows)('prices cache writes with no TTL split at the fallback window: $name', ({ lines, point }) => {
    const view = build(lines);

    expect(lastRequest(view)?.cost?.point).toBeCloseTo(point, 9);
  });
});

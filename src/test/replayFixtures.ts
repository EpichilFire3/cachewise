import type { ModelPrice, PriceFile } from '../core/pricing';
import { replayHistory, type PolicyId, type PolicyResult, type ReplayResult } from '../core/replay';
import { buildCharts, type Charts, type ClosedAway, type MedianPrefix } from '../core/replayCharts';
import { buildSession, type SessionView } from '../core/sessions';
import { parseTranscript } from '../core/transcript';
import { assistant, humanPrompt, jsonl, SEC, T0, toolResult, type Usage } from './jsonl';

// Builders for the replay tests (spec Behaviour 13 to 18). Sessions are built from synthetic
// transcript text through parseTranscript and buildSession with an explicit price file, so every
// expected figure is hand-derived from PRICE below and spec Behaviour 10.

export const MIN = 60 * SEC;

/** The prefix every keep-warm fixture carries: 100,000 tokens. */
export const PREFIX = 100_000;

export const REPLAY_MODEL = 'model-r';

/** One dollar per million input tokens, so a token count over a million is its dollar figure. */
export const PRICE: ModelPrice = {
  inputPerM: 1,
  outputPerM: 5,
  write5mMult: 1.25,
  write1hMult: 2,
  readMult: 0.1,
  checked: '2026-11-30',
  verified: true,
};

export const PRICES: PriceFile = { [REPLAY_MODEL]: PRICE };

export function req(id: string, at: number, usage: Usage, stop = 'tool_use'): string {
  return assistant({ id, at, model: REPLAY_MODEL, usage, stop });
}

export function session(lines: string[], subagents: string[][] = [], id = 'sess-1'): SessionView {
  return buildSession(
    id,
    'proj-a',
    parseTranscript(jsonl(...lines)),
    subagents.map((runLines, i) => ({ id: `agent-${i}`, parsed: parseTranscript(jsonl(...runLines)) })),
    PRICES,
  ).view;
}

export function policy(result: ReplayResult, id: PolicyId): PolicyResult {
  const found = result.policies.find((p) => p.id === id);
  if (found === undefined) throw new Error(`the replay has no policy ${id}`);
  return found;
}

/** The replay the Replay chart tests draw: one session, a 1-hour write of PREFIX tokens, then a read of them 10 minutes later. */
export function replay(): ReplayResult {
  return replayHistory([session([req('msg_1', T0, { write1h: PREFIX }), req('msg_2', T0 + 10 * MIN, { read: PREFIX })])], PRICES);
}

/** Forty closed non-busy away gaps of 1 to 40 minutes: past the 30-gap floor, so the next-ping curve is drawn. */
export function nonBusyGaps(): ClosedAway[] {
  return Array.from({ length: 40 }, (_, k) => ({ end: T0 + (k + 1) * 60 * MIN, durationMs: (k + 1) * MIN, busy: false }));
}

/** The Replay charts over the closed away gaps, every request's prefix PREFIX on REPLAY_MODEL, with their median prefix. */
export function chartsOf(closed: ClosedAway[]): { charts: Charts; median: MedianPrefix } {
  const charts = buildCharts(closed, [{ prefix: PREFIX, model: REPLAY_MODEL }], PRICES);
  if (charts.median === null) throw new Error('the charts carry no median prefix');
  return { charts, median: charts.median };
}

export function times(count: number, ms: number): number[] {
  return Array.from({ length: count }, () => ms);
}

export interface AwayLines {
  lines: string[];
  /** Time of the last request, the end-of-turn reply that opens the next away gap. */
  last: number;
}

/**
 * One timeline of end-of-turn replies. Away gap k lasts awayMs[k] from a reply to the next human
 * prompt, which is answered 1 s later. The first reply writes PREFIX tokens; every later one reads
 * PREFIX tokens, so every request's prefix is PREFIX. No background task, so every away gap is non-busy.
 */
export function awayLines(awayMs: number[]): AwayLines {
  const lines: string[] = [humanPrompt(T0 - SEC), req('msg_0', T0, { write1h: PREFIX }, 'end_turn')];
  let last = T0;
  awayMs.forEach((ms, k) => {
    lines.push(humanPrompt(last + ms));
    last = last + ms + SEC;
    lines.push(req(`msg_${k + 1}`, last, { read: PREFIX }, 'end_turn'));
  });
  return { lines, last };
}

export function awaySession(awayMs: number[]): SessionView {
  return session(awayLines(awayMs).lines);
}

/**
 * One timeline of tool-use replies inside a single turn: request gap k lasts gapMs[k], with a tool
 * result 1 s before the next request. No reply ends its turn, so no request gap is in an away gap.
 */
export function workingSession(gapMs: number[]): SessionView {
  const lines: string[] = [humanPrompt(T0 - SEC), req('msg_0', T0, { write1h: PREFIX })];
  let last = T0;
  gapMs.forEach((ms, k) => {
    lines.push(toolResult(last + ms - SEC, `toolu_${k}`));
    last += ms;
    lines.push(req(`msg_${k + 1}`, last, { read: PREFIX }));
  });
  return session(lines);
}

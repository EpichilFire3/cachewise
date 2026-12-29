import type { PriceFile } from '../core/pricing';
import { buildSession, type SessionView } from '../core/sessions';
import { parseTranscript } from '../core/transcript';
import { assistant, HOUR, humanPrompt, jsonl, SEC, T0, type Usage } from './jsonl';
import { MIN, PRICE, REPLAY_MODEL } from './replayFixtures';

// Transcripts of a person coming back to a session, for the week tests. A cold return here is a turn that
// wrote its tokens to the 5-minute cache, an away gap, and a reply that writes them all again: the rewrite is
// those tokens, its cause expiry, its extra cost the write price less the read price (rewriteCause.test.ts).

export const WEEK = 7 * 24 * HOUR;

/** Ten times the price of REPLAY_MODEL. */
export const DEAR_MODEL = 'model-dear';

/** In no price file. */
export const UNPRICED_MODEL = 'model-without-a-price';

const WEEK_PRICES: PriceFile = { [REPLAY_MODEL]: PRICE, [DEAR_MODEL]: { ...PRICE, inputPerM: 10 } };

export function weekSession(lines: string[], id = 'sess-1', subagents: string[][] = []): SessionView {
  return buildSession(
    id,
    'proj-a',
    parseTranscript(jsonl(...lines)),
    subagents.map((run, i) => ({ id: `agent-${i}`, parsed: parseTranscript(jsonl(...run)) })),
    WEEK_PRICES,
  ).view;
}

/** A reply that ends its turn unless told otherwise. */
export function reply(id: string, at: number, usage: Usage, model = REPLAY_MODEL, stop = 'end_turn'): string {
  return assistant({ id, at, model, usage, stop });
}

/** The end of the turn the person walks away from: the prompt, and a reply at `at` that wrote 100,000 tokens for 5 minutes. */
export const leaving = (at = T0): string[] => [humanPrompt(at - SEC), reply('msg_left', at, { write5m: 100_000 })];

export interface Comeback {
  /** When the turn before the away gap ended. */
  leftAt?: number;
  awayMs?: number;
  tokens?: number;
  model?: string;
}

export function coldReturn({ leftAt = T0, awayMs = 30 * MIN, tokens = 100_000, model = REPLAY_MODEL }: Comeback = {}): string[] {
  const back = leftAt + awayMs;
  return [
    humanPrompt(leftAt - SEC),
    reply('msg_left', leftAt, { write5m: tokens }, model),
    humanPrompt(back),
    reply('msg_back', back + SEC, { write5m: tokens }, model),
  ];
}

/** The same entries as a fork's file holds them. */
export function copiedInto(forkId: string, sourceId: string, lines: string[]): string[] {
  return lines.map((line, i) =>
    JSON.stringify({
      ...(JSON.parse(line) as Record<string, unknown>),
      sessionId: forkId,
      uuid: `copy-uuid-${i}`,
      forkedFrom: { sessionId: sourceId, messageUuid: `source-uuid-${i}` },
    }),
  );
}

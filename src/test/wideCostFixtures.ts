import type { ModelPrice } from '../core/pricing';
import { buildSession, type SessionView } from '../core/sessions';
import { parseTranscript } from '../core/transcript';
import { humanPrompt, jsonl, SEC, T0 } from './jsonl';
import { liveReq, WAKE_1H } from './liveFixtures';

// A session whose costs are ranges, for the tests of the decimals a cost is written with (spec e2-tokens-first
// Behaviour 3). The price is unverified, so a cost runs from 0.8x to 1.25x of its point.

const WIDE_MODEL = 'model-wide';

/**
 * $4 per million input. 100,000 tokens on the 1-hour window: read 0.04 (0.032 to 0.05), written 0.80 (0.64 to
 * 1.00), penalty 0.76 (0.608 to 0.95). At four decimals the first and the last would read $0.0320 and $0.6080.
 */
const WIDE_PRICE: ModelPrice = {
  inputPerM: 4,
  outputPerM: 20,
  write5mMult: 1.25,
  write1hMult: 2,
  readMult: 0.1,
  checked: '2026-11-30',
  verified: false,
};

/** One request at T0 of 100,000 input-side tokens and 5,000 output, written for 1 hour, stopped with `stop`. */
export function wideSession(stop: string): SessionView {
  const text = jsonl(humanPrompt(T0 - SEC), liveReq('msg_1', T0, WAKE_1H, stop, WIDE_MODEL));
  return buildSession('sess-1', 'proj-a', parseTranscript(text), [], { [WIDE_MODEL]: WIDE_PRICE }).view;
}

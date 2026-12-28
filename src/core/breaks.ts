// Pure: the breaks of the loaded history and which of them found the cache gone cold. Like week.ts, coldness is read from the rewrite the one deciding function already worked out, never estimated from the length of a gap.
import { MINUTE } from './keepWarm';
import type { SessionView } from './sessions';
import { returnsOf } from './week';
import { sessionName } from './wording';

/** An away gap that has ended, with the request that came after it. */
export interface Break {
  durationMs: number;
  /** When the human prompt ended it. */
  end: number;
  busy: boolean;
  /** The session's next request is a rewrite caused by expiry. A break with no request after it is not one. */
  isColdReturn: boolean;
  /** The tokens that rewrite read again; 0 unless a cold return. */
  tokens: number;
  session: string;
}

/** Every closed away gap of every session, busy ones included, each matched to the first request of the session's own conversation at or after its end. */
export function breaksOf(sessions: SessionView[]): Break[] {
  return sessions.flatMap((session) => {
    const name = sessionName(session);
    return returnsOf(session).map(({ at, awayMs, busy, rewrite }): Break => {
      const isColdReturn = rewrite?.cause === 'expiry';
      return { durationMs: awayMs, end: at, busy, isColdReturn, tokens: isColdReturn ? rewrite.tokens : 0, session: name };
    });
  });
}

/** The lengths, in minutes, where one bar of the histogram ends and the next starts; 5 and 60 are where the cache windows end. */
const BIN_ENDS = [1, 2, 5, 10, 15, 30, 60, 120, 240, 480];

/** One bar of the histogram: the breaks longer than `fromMin` and at most `toMin`; `toMin` null: however long. */
export interface LengthBin {
  fromMin: number;
  toMin: number | null;
  warm: number;
  cold: number;
}

export function lengthBins(breaks: Break[]): LengthBin[] {
  const bins: LengthBin[] = [0, ...BIN_ENDS].map((fromMin, i) => ({ fromMin, toMin: BIN_ENDS[i] ?? null, warm: 0, cold: 0 }));
  for (const b of breaks) {
    const bin = bins.find((c) => c.toMin === null || b.durationMs <= c.toMin * MINUTE) as LengthBin;
    bin[b.isColdReturn ? 'cold' : 'warm']++;
  }
  return bins;
}

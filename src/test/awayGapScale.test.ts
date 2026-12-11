import { performance } from 'node:perf_hooks';
import { describe, expect, it } from 'vitest';
import { buildSession, type AwayGapView } from '../core/sessions';
import { PARSER_VERSION, type BackgroundTask, type ParsedFile, type RawRequest } from '../core/transcript';
import { MODEL, SEC, T0 } from './jsonl';

// Spec Behaviour 28: building a session's away gaps is near-linear in requests, prompts, background
// tasks and schedule calls, with the same output as before. Fixture (ledger matrix):
// request k at T0 + k min, ending its turn; its human prompt at T0 + k min + 30 s, so away gap k is
// [T0 + k min, T0 + k min + 30 s]. Even k: task from 10 s before the gap to 15 s into it, busy,
// overlap 15,000 ms. Odd k: task from 20 s to 5 s before the gap, not busy, overlap 0. No task
// reaches a neighbouring gap and no request falls inside a gap, so no wakeups.

const MIN = 60 * SEC;
const TURNS = 20_000;
/** The spec's bound for building the view: under 2 seconds. */
const BOUND_MS = 2_000;
/** Ruling 1: long enough that a slow build fails on the bound assertion, not on the timeout. */
const SCALE_MS = 60_000;

function turnRequest(k: number): RawRequest {
  return { ts: T0 + k * MIN, model: MODEL, input: 10, read: 0, write5m: 0, write1h: 0, writeUnsplit: 0, output: 5, stop: 'end_turn', segment: 0 };
}

function busyTask(k: number): BackgroundTask {
  return { start: T0 + k * MIN - 10 * SEC, end: T0 + k * MIN + 15 * SEC };
}

function idleTask(k: number): BackgroundTask {
  return { start: T0 + k * MIN - 20 * SEC, end: T0 + k * MIN - 5 * SEC };
}

function manyTurns(): ParsedFile {
  return {
    parserVersion: PARSER_VERSION,
    requests: Array.from({ length: TURNS }, (_, k) => turnRequest(k)),
    prompts: Array.from({ length: TURNS }, (_, k) => ({ ts: T0 + k * MIN + 30 * SEC, cls: 'human' as const })),
    scheduleCalls: [],
    tasks: Array.from({ length: TURNS }, (_, k) => (k % 2 === 0 ? busyTask(k) : idleTask(k))),
    lastTs: T0 + (TURNS - 1) * MIN + 30 * SEC,
    firstTs: T0 - 10 * SEC,
    customTitle: null,
    generatedTitle: null,
    counts: { linesRead: 3 * TURNS, skipped: 0, otherUser: 0, orphanNotifications: 0, unsplitWrites: 0 },
  };
}

/** Ruling 2: the spec does not state the gaps' order, so they are compared by start. */
function byStart(gaps: AwayGapView[]): AwayGapView[] {
  return [...gaps].sort((a, b) => a.start - b.start);
}

describe('buildSession away gaps on a session of 20,000 turns', () => {
  it(
    'builds the view of 20,000 turns, 20,000 prompts and 20,000 background tasks in under 2 seconds',
    () => {
      const parsed = manyTurns();

      const started = performance.now();
      buildSession('sess-turns', 'proj-a', parsed, [], {});
      const elapsedMs = performance.now() - started;

      expect(elapsedMs).toBeLessThan(BOUND_MS);
    },
    SCALE_MS,
  );

  it(
    'ends each of 20,000 away gaps at its own human prompt',
    () => {
      const parsed = manyTurns();

      const { view } = buildSession('sess-turns', 'proj-a', parsed, [], {});

      expect(byStart(view.awayGaps).map((g) => ({ start: g.start, end: g.end }))).toEqual(
        Array.from({ length: TURNS }, (_, k) => ({ start: T0 + k * MIN, end: T0 + k * MIN + 30 * SEC })),
      );
    },
    SCALE_MS,
  );

  it(
    'gives each of 20,000 away gaps the busy flag and overlap length of its own background task',
    () => {
      const parsed = manyTurns();
      const busy = { busy: true, overlapMs: 15_000 };
      const idle = { busy: false, overlapMs: 0 };

      const { view } = buildSession('sess-turns', 'proj-a', parsed, [], {});

      expect(byStart(view.awayGaps).map((g) => ({ busy: g.busy, overlapMs: g.overlapMs }))).toEqual(
        Array.from({ length: TURNS }, (_, k) => (k % 2 === 0 ? busy : idle)),
      );
    },
    SCALE_MS,
  );

  it(
    'records no wakeup in any of 20,000 away gaps',
    () => {
      const parsed = manyTurns();

      const { view } = buildSession('sess-turns', 'proj-a', parsed, [], {});

      expect(byStart(view.awayGaps).map((g) => g.wakeups)).toEqual(Array.from({ length: TURNS }, () => []));
    },
    SCALE_MS,
  );
});

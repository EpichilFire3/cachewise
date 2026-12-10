import { describe, expect, it } from 'vitest';
import { assistant, compaction, lines, taskNotification, toolResult, toolUse, typedPrompt } from '../test/fixtures';
import { parseTranscript } from './transcript';
import { buildSession } from './sessions';
import type { PriceFile } from './pricing';

const prices: PriceFile = {
  'claude-sonnet-5-5': { inputPerM: 2, outputPerM: 10, write5mMult: 1.25, write1hMult: 2, readMult: 0.1, checked: '2026-12-10', verified: false },
};
const session = (text: string) => buildSession('s', 'p', parseTranscript(text), [], prices);

describe('requests', () => {
  it('counts one request per distinct message id and prices it once', () => {
    const u = { input: 10, write1h: 1000, output: 100 };
    const text = lines(assistant('m1', 0, u, null), assistant('m1', 0, u, null), assistant('m1', 0, u, 'tool_use'), assistant('m2', 1, u), assistant('m2', 1, u));
    const parsed = parseTranscript(text);
    expect(parsed.requests).toHaveLength(2);
    expect(parsed.requests[0]?.stop).toBe('tool_use');
    const { view } = session(text);
    expect(view.requestCount).toBe(2);
    // (10 + 1000*2) * $2/M + 100 * $10/M = 0.00402 + 0.001 = 0.00502, twice
    expect(view.cost.point).toBeCloseTo(2 * 0.00502, 8);
  });

  it('keeps numbers only', () => {
    expect(JSON.stringify(parseTranscript(lines(assistant('m1', 0, {}), typedPrompt(1))))).not.toContain('SECRET');
  });

  it('badges warm, cold and uncached', () => {
    const { view } = session(lines(assistant('a', 0, { write5m: 5 }, 'tool_use'), assistant('b', 1, { read: 5 }, 'tool_use'), assistant('c', 2, { input: 5 })));
    expect(view.timelines[0]?.requests.map((r) => r.badge)).toEqual(['cold', 'warm', 'uncached']);
  });

  it('splits segments at a compaction marker', () => {
    const { view } = session(lines(assistant('a', 0, { write1h: 5 }, 'tool_use'), compaction(1), assistant('b', 2, { write1h: 5 })));
    expect(view.timelines.map((t) => t.requests.length)).toEqual([1, 1]);
  });

  it('takes the latest writing window for a request that wrote nothing, else 1 hour', () => {
    const { view } = session(lines(assistant('a', 0, { read: 5 }, 'tool_use'), assistant('b', 1, { write5m: 5 }, 'tool_use'), assistant('c', 2, { read: 5 })));
    expect(view.timelines[0]?.requests.map((r) => r.window)).toEqual(['1h', '5m', '5m']);
  });
});

describe('away gaps', () => {
  it('shows one wakeup caused by a task notification, ending at the typed prompt', () => {
    const { view, counts } = session(
      lines(
        typedPrompt(0),
        assistant('a', 1, { write1h: 5 }),
        taskNotification(10, 'unknown'),
        toolResult(11),
        assistant('b', 12, { read: 5 }, 'tool_use'),
        typedPrompt(30),
        assistant('c', 31, { read: 5 }),
      ),
    );
    expect(view.awayGaps[0]).toMatchObject({ start: Date.parse('2026-01-01T10:01:00Z'), end: Date.parse('2026-01-01T10:30:00Z') });
    expect(view.awayGaps[0]?.wakeups.map((w) => w.cause)).toEqual(['task notification']);
    expect(counts.wakeCauses['task notification']).toBe(1);
  });

  it('never lets a tool result end an away gap', () => {
    const { view } = session(lines(assistant('a', 0, {}), toolResult(5), assistant('b', 6, {})));
    expect(view.awayGaps[0]?.end).toBeNull();
  });

  it('marks a gap busy with the overlap of a background task', () => {
    const start = assistant('a', 0, {}, 'tool_use', [toolUse('bg1', 'Bash', { run_in_background: true })]);
    const { view } = session(lines(typedPrompt(0), start, assistant('b', 1, {}), taskNotification(21, 'bg1'), typedPrompt(40)));
    expect(view.awayGaps[0]).toMatchObject({ busy: true, overlapMs: 20 * 60_000 });
  });

  it('turns cause other into scheduled wakeup after a ScheduleWakeup call', () => {
    const sched = assistant('a', 0, {}, 'tool_use', [toolUse('s1', 'ScheduleWakeup')]);
    const { view } = session(lines(sched, assistant('b', 1, {}), assistant('c', 30, {})));
    expect(view.awayGaps[0]?.wakeups.map((w) => w.cause)).toEqual(['scheduled wakeup']);
  });
});

describe('parse report', () => {
  it('counts an unparseable line but not a half-written last line', () => {
    const text = `${lines(assistant('a', 0, {}))}not json\n${assistant('b', 1, {}).slice(0, 40)}`;
    const parsed = parseTranscript(text);
    expect(parsed.counts.skipped).toBe(1);
    expect(parsed.counts.linesRead).toBe(1);
  });

  it('counts an orphan notification and starts no task', () => {
    const parsed = parseTranscript(lines(taskNotification(0, 'nope')));
    expect(parsed.counts.orphanNotifications).toBe(1);
    expect(parsed.tasks).toEqual([]);
  });

  it('counts unsplit writes and prices them at the fallback window', () => {
    const entry = JSON.parse(assistant('a', 0, {})) as { message: { usage: Record<string, unknown> } };
    entry.message.usage = { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 1000 };
    const parsed = parseTranscript(lines(JSON.stringify(entry)));
    expect(parsed.counts.unsplitWrites).toBe(1);
    const { view } = buildSession('s', 'p', parsed, [], prices);
    expect(view.cost.point).toBeCloseTo((1000 * 2 * 2) / 1e6, 10);
  });

  it('treats a backwards timestamp as a zero gap and counts it', () => {
    const { view, counts } = session(lines(assistant('a', 5, {}, 'tool_use'), assistant('b', 1, {})));
    expect(counts.negativeGaps).toBe(1);
    const gaps = view.timelines.flatMap((t) => t.requests.map((r) => r.gapMs));
    expect(gaps).toHaveLength(2);
    expect(gaps.filter((g) => g !== null && g < 0)).toEqual([]);
  });
});

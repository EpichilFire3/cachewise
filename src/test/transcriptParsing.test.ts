import { describe, expect, it } from 'vitest';
import { parseTranscript, type BackgroundTask, type StopReason, type UserClass } from '../core/transcript';
import {
  assistant,
  compaction,
  humanPrompt,
  iso,
  jsonl,
  PRIVATE,
  SEC,
  T0,
  taskNotification,
  taskNotificationText,
  toolResult,
  toolUse,
  user,
  type UserSpec,
} from './jsonl';

// Spec Behaviour 2: five assistant entries, two distinct message ids, identical usage per id.
const repeatedIds = jsonl(
  assistant({ id: 'msg_A', at: T0, usage: { input: 100, output: 1 } }),
  assistant({ id: 'msg_A', at: T0, usage: { input: 100, output: 1 } }),
  assistant({ id: 'msg_A', at: T0, usage: { input: 100, output: 1 } }),
  assistant({ id: 'msg_B', at: T0 + 5 * SEC, usage: { input: 200, output: 1 } }),
  assistant({ id: 'msg_B', at: T0 + 5 * SEC, usage: { input: 200, output: 1 } }),
);

describe('parseTranscript requests', () => {
  it('keeps the timestamp, model, token counts, stop reason and segment of an assistant entry', () => {
    const parsed = parseTranscript(
      jsonl(
        assistant({
          id: 'msg_1',
          at: T0,
          model: 'model-a',
          stop: 'end_turn',
          usage: { input: 10, read: 200, write5m: 30, write1h: 40, output: 50 },
        }),
      ),
    );

    expect(parsed.requests).toEqual([
      {
        ts: T0,
        model: 'model-a',
        input: 10,
        read: 200,
        write5m: 30,
        write1h: 40,
        writeUnsplit: 0,
        output: 50,
        stop: 'end_turn',
        segment: 0,
        messageId: 'msg_1',
      },
    ]);
  });

  it('counts five assistant entries with two distinct message ids as two requests', () => {
    const parsed = parseTranscript(repeatedIds);

    expect(parsed.requests).toHaveLength(2);
  });

  it('counts the usage of a repeated message id once', () => {
    const parsed = parseTranscript(repeatedIds);

    expect(parsed.requests.map((r) => r.input).sort((a, b) => a - b)).toEqual([100, 200]);
  });

  const stopRows: { logged: string | null; expected: StopReason }[] = [
    { logged: 'tool_use', expected: 'tool_use' },
    { logged: 'end_turn', expected: 'end_turn' },
    { logged: 'stop_sequence', expected: 'other' },
    { logged: null, expected: 'other' },
    { logged: 'max_tokens', expected: 'other' },
  ];

  it.each(stopRows)('maps stop reason $logged to $expected', ({ logged, expected }) => {
    const parsed = parseTranscript(jsonl(assistant({ id: 'msg_1', at: T0, stop: logged })));

    expect(parsed.requests.map((r) => r.stop)).toEqual([expected]);
  });

  it('keeps cache writes without a TTL split as unsplit writes', () => {
    const parsed = parseTranscript(jsonl(assistant({ id: 'msg_1', at: T0, usage: { unsplit: 300 } })));

    expect(parsed.requests.map((r) => ({ write5m: r.write5m, write1h: r.write1h, writeUnsplit: r.writeUnsplit }))).toEqual([
      { write5m: 0, write1h: 0, writeUnsplit: 300 },
    ]);
  });

  it('counts a request with cache writes but no TTL split in the parse counts', () => {
    const parsed = parseTranscript(
      jsonl(
        assistant({ id: 'msg_1', at: T0, usage: { write1h: 100 } }),
        assistant({ id: 'msg_2', at: T0 + SEC, usage: { unsplit: 300 } }),
      ),
    );

    expect(parsed.counts.unsplitWrites).toBe(1);
  });

  const segmentRows: { name: string; lines: string[]; segments: number[] }[] = [
    {
      name: 'no marker',
      lines: [assistant({ id: 'msg_1', at: T0 }), assistant({ id: 'msg_2', at: T0 + 10 * SEC })],
      segments: [0, 0],
    },
    {
      name: 'one marker',
      lines: [assistant({ id: 'msg_1', at: T0 }), compaction(T0 + 5 * SEC), assistant({ id: 'msg_2', at: T0 + 10 * SEC })],
      segments: [0, 1],
    },
    {
      name: 'two markers',
      lines: [
        assistant({ id: 'msg_1', at: T0 }),
        compaction(T0 + 5 * SEC),
        assistant({ id: 'msg_2', at: T0 + 10 * SEC }),
        compaction(T0 + 15 * SEC),
        assistant({ id: 'msg_3', at: T0 + 20 * SEC }),
      ],
      segments: [0, 1, 2],
    },
  ];

  it.each(segmentRows)('numbers segments by compactions before the request: $name', ({ lines, segments }) => {
    const parsed = parseTranscript(jsonl(...lines));

    expect([...parsed.requests].sort((a, b) => a.ts - b.ts).map((r) => r.segment)).toEqual(segments);
  });
});

describe('parseTranscript lines', () => {
  it('skips and counts an unparseable line', () => {
    const parsed = parseTranscript(
      jsonl(assistant({ id: 'msg_1', at: T0 }), 'this is not json', assistant({ id: 'msg_2', at: T0 + 2 * SEC })),
    );

    expect(parsed.counts.skipped).toBe(1);
  });

  it('continues reading after an unparseable line', () => {
    const parsed = parseTranscript(
      jsonl(assistant({ id: 'msg_1', at: T0 }), 'this is not json', assistant({ id: 'msg_2', at: T0 + 2 * SEC })),
    );

    expect(parsed.requests.map((r) => r.ts).sort((a, b) => a - b)).toEqual([T0, T0 + 2 * SEC]);
  });

  it('treats a half-written last line as not yet written, not as skipped', () => {
    const halfWritten = assistant({ id: 'msg_2', at: T0 + 2 * SEC }).slice(0, 40);
    const parsed = parseTranscript(jsonl(assistant({ id: 'msg_1', at: T0 })) + halfWritten);

    expect(parsed.counts.skipped).toBe(0);
  });

  it('does not count a half-written last line as read', () => {
    const halfWritten = assistant({ id: 'msg_2', at: T0 + 2 * SEC }).slice(0, 40);
    const parsed = parseTranscript(jsonl(humanPrompt(T0), assistant({ id: 'msg_1', at: T0 + SEC })) + halfWritten);

    expect(parsed.counts.linesRead).toBe(2);
  });

  it('counts every complete line as read', () => {
    const parsed = parseTranscript(
      jsonl(humanPrompt(T0), assistant({ id: 'msg_1', at: T0 + SEC }), toolResult(T0 + 2 * SEC, 'toolu_1')),
    );

    expect(parsed.counts.linesRead).toBe(3);
  });

  it('does not skip parseable entries of other types', () => {
    const parsed = parseTranscript(
      jsonl(
        JSON.stringify({ type: 'attachment', timestamp: iso(T0), attachment: { type: 'todo' } }),
        JSON.stringify({ type: 'queue-operation', timestamp: iso(T0 + SEC), operation: 'enqueue' }),
        JSON.stringify({ type: 'file-history-snapshot', messageId: 'm1', snapshot: {} }),
        assistant({ id: 'msg_1', at: T0 + 2 * SEC }),
      ),
    );

    expect(parsed.counts.skipped).toBe(0);
  });
});

describe('parseTranscript user entries', () => {
  // Spec Behaviour 5, first rule that matches.
  const classRows: { name: string; spec: UserSpec; prompts: { ts: number; cls: UserClass }[] }[] = [
    {
      name: 'a tool result is left out even with origin kind human',
      spec: { at: T0, content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: 'ok' }], origin: 'human' },
      prompts: [],
    },
    { name: 'origin kind human is a human prompt', spec: { at: T0, content: 'hi', origin: 'human' }, prompts: [{ ts: T0, cls: 'human' }] },
    {
      name: 'origin kind task-notification is a task notification',
      spec: { at: T0, content: taskNotificationText('toolu_1'), origin: 'task-notification' },
      prompts: [{ ts: T0, cls: 'task' }],
    },
    { name: 'origin kind peer is a subagent hand-back', spec: { at: T0, content: 'result', origin: 'peer' }, prompts: [{ ts: T0, cls: 'handback' }] },
    {
      name: 'another origin kind is other',
      spec: { at: T0, content: 'continue', origin: 'auto-continuation' },
      prompts: [{ ts: T0, cls: 'other' }],
    },
    { name: 'meta with no origin is left out', spec: { at: T0, content: 'meta', isMeta: true }, prompts: [] },
    {
      name: 'meta with prompt source typed and no origin is left out',
      spec: { at: T0, content: 'meta', isMeta: true, promptSource: 'typed' },
      prompts: [],
    },
    { name: 'prompt source typed is a human prompt', spec: { at: T0, content: 'hi', promptSource: 'typed' }, prompts: [{ ts: T0, cls: 'human' }] },
    { name: 'prompt source sdk is a human prompt', spec: { at: T0, content: 'hi', promptSource: 'sdk' }, prompts: [{ ts: T0, cls: 'human' }] },
    { name: 'prompt source system is other', spec: { at: T0, content: 'sys', promptSource: 'system' }, prompts: [{ ts: T0, cls: 'other' }] },
    {
      name: 'a task-notification tag with no origin is a task notification',
      spec: { at: T0, content: taskNotificationText('toolu_1') },
      prompts: [{ ts: T0, cls: 'task' }],
    },
    { name: 'plain text with no origin, source or meta is a human prompt', spec: { at: T0, content: 'hi' }, prompts: [{ ts: T0, cls: 'human' }] },
    {
      name: 'an unknown prompt source with no origin matches no rule and is other',
      spec: { at: T0, content: 'hi', promptSource: 'hook' },
      prompts: [{ ts: T0, cls: 'other' }],
    },
  ];

  it.each(classRows)('classifies a user entry: $name', ({ spec, prompts }) => {
    const parsed = parseTranscript(jsonl(user(spec)));

    expect(parsed.prompts).toEqual(prompts);
  });

  const otherRows: { name: string; spec: UserSpec; otherUser: number }[] = [
    { name: 'another origin kind', spec: { at: T0, content: 'continue', origin: 'auto-continuation' }, otherUser: 1 },
    { name: 'prompt source system', spec: { at: T0, content: 'sys', promptSource: 'system' }, otherUser: 1 },
    { name: 'an unknown prompt source', spec: { at: T0, content: 'hi', promptSource: 'hook' }, otherUser: 1 },
    { name: 'a human prompt is not other', spec: { at: T0, content: 'hi', origin: 'human' }, otherUser: 0 },
    { name: 'a tool result is not other', spec: { at: T0, content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: 'ok' }] }, otherUser: 0 },
    { name: 'a meta entry is not other', spec: { at: T0, content: 'meta', isMeta: true }, otherUser: 0 },
  ];

  it.each(otherRows)('counts a user entry of class other in the parse counts: $name', ({ spec, otherUser }) => {
    const parsed = parseTranscript(jsonl(user(spec)));

    expect(parsed.counts.otherUser).toBe(otherUser);
  });
});

describe('parseTranscript background tasks', () => {
  // Spec Behaviour 7.
  const taskRows: { name: string; lines: string[]; tasks: BackgroundTask[] }[] = [
    {
      name: 'a tool call with run in background, ended by its task notification',
      lines: [
        assistant({ id: 'msg_1', at: T0, content: [toolUse('toolu_bg', 'Bash', { command: 'make', run_in_background: true })] }),
        toolResult(T0 + SEC, 'toolu_bg'),
        taskNotification(T0 + 60 * SEC, 'toolu_bg'),
      ],
      tasks: [{ start: T0, end: T0 + 60 * SEC }],
    },
    {
      name: 'a Monitor call, ended by its task notification',
      lines: [
        assistant({ id: 'msg_1', at: T0, content: [toolUse('toolu_bg', 'Monitor', { command: 'tail' })] }),
        toolResult(T0 + SEC, 'toolu_bg'),
        taskNotification(T0 + 60 * SEC, 'toolu_bg'),
      ],
      tasks: [{ start: T0, end: T0 + 60 * SEC }],
    },
    {
      name: 'a background call with no notification by the end of the log is still running',
      lines: [
        assistant({ id: 'msg_1', at: T0, content: [toolUse('toolu_bg', 'Bash', { command: 'make', run_in_background: true })] }),
        toolResult(T0 + SEC, 'toolu_bg'),
      ],
      tasks: [{ start: T0, end: null }],
    },
    {
      name: 'a tool call without run in background starts no task',
      lines: [
        assistant({ id: 'msg_1', at: T0, content: [toolUse('toolu_fg', 'Bash', { command: 'ls' })] }),
        toolResult(T0 + SEC, 'toolu_fg'),
      ],
      tasks: [],
    },
  ];

  it.each(taskRows)('records a background task: $name', ({ lines, tasks }) => {
    const parsed = parseTranscript(jsonl(...lines));

    expect(parsed.tasks).toEqual(tasks);
  });

  it('counts a task notification with no starting tool call and starts no background task', () => {
    const parsed = parseTranscript(jsonl(assistant({ id: 'msg_1', at: T0 }), taskNotification(T0 + 60 * SEC, 'toolu_missing')));

    expect({ orphans: parsed.counts.orphanNotifications, tasks: parsed.tasks }).toEqual({ orphans: 1, tasks: [] });
  });
});

describe('parseTranscript privacy', () => {
  it('keeps no transcript text in the parsed file', () => {
    const parsed = parseTranscript(
      jsonl(
        humanPrompt(T0, PRIVATE),
        assistant({
          id: 'msg_1',
          at: T0 + SEC,
          stop: 'tool_use',
          content: [
            { type: 'text', text: PRIVATE },
            toolUse('toolu_1', 'Bash', { command: PRIVATE, run_in_background: true }),
          ],
        }),
        toolResult(T0 + 2 * SEC, 'toolu_1', PRIVATE),
        assistant({ id: 'msg_2', at: T0 + 3 * SEC, stop: 'end_turn', content: [{ type: 'text', text: PRIVATE }] }),
        taskNotification(T0 + 60 * SEC, 'toolu_1', PRIVATE),
        user({ at: T0 + 70 * SEC, content: PRIVATE, origin: 'peer' }),
      ),
    );

    expect(JSON.stringify(parsed)).not.toContain(PRIVATE);
  });
});

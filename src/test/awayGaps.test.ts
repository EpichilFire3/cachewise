import { afterEach, describe, expect, it } from 'vitest';
import type { WakeCause } from '../core/sessions';
import {
  assistant,
  humanPrompt,
  jsonl,
  loadFixture,
  oneSession,
  onlySessionDetail,
  removeTempDirs,
  SEC,
  T0,
  taskNotification,
  taskNotificationText,
  toolResult,
  toolUse,
  user,
} from './jsonl';

afterEach(removeTempDirs);

describe('away gaps in GET /api/sessions/:id', () => {
  it('shows one away gap with one task-notification wakeup ending at the typed prompt', async () => {
    const loaded = await loadFixture(
      oneSession(
        humanPrompt(T0),
        assistant({ id: 'msg_1', at: T0 + 1 * SEC, stop: 'end_turn' }),
        taskNotification(T0 + 60 * SEC, 'toolu_elsewhere'),
        assistant({ id: 'msg_2', at: T0 + 61 * SEC, stop: 'end_turn' }),
        humanPrompt(T0 + 120 * SEC),
      ),
    );

    const body = await onlySessionDetail(loaded);

    expect(body.awayGaps.map((g) => ({ start: g.start, end: g.end, wakeups: g.wakeups }))).toEqual([
      { start: T0 + 1 * SEC, end: T0 + 120 * SEC, wakeups: [{ ts: T0 + 61 * SEC, cause: 'task notification' }] },
    ]);
  });

  it('does not end an away gap at a tool-result user entry', async () => {
    const loaded = await loadFixture(
      oneSession(
        humanPrompt(T0),
        assistant({ id: 'msg_1', at: T0 + 1 * SEC, stop: 'end_turn' }),
        toolResult(T0 + 30 * SEC, 'toolu_late'),
        humanPrompt(T0 + 120 * SEC),
      ),
    );

    const body = await onlySessionDetail(loaded);

    expect(body.awayGaps.map((g) => ({ start: g.start, end: g.end }))).toEqual([{ start: T0 + 1 * SEC, end: T0 + 120 * SEC }]);
  });

  it('leaves an away gap with no later human prompt open', async () => {
    const loaded = await loadFixture(oneSession(humanPrompt(T0), assistant({ id: 'msg_1', at: T0 + 1 * SEC, stop: 'end_turn' })));

    const body = await onlySessionDetail(loaded);

    expect(body.awayGaps.map((g) => ({ start: g.start, end: g.end }))).toEqual([{ start: T0 + 1 * SEC, end: null }]);
  });

  it('gives a session no away gap from its subagent run turn ends', async () => {
    const loaded = await loadFixture({
      'proj-a/sess-1.jsonl': jsonl(humanPrompt(T0), assistant({ id: 'msg_1', at: T0 + 1 * SEC, stop: 'tool_use' })),
      'proj-a/sess-1/subagents/agent-a1.jsonl': jsonl(
        user({ at: T0 + 2 * SEC, content: 'do the subtask' }),
        assistant({ id: 'msg_a1', at: T0 + 3 * SEC, stop: 'end_turn' }),
        assistant({ id: 'msg_a2', at: T0 + 60 * SEC, stop: 'end_turn' }),
      ),
    });

    const body = await onlySessionDetail(loaded);

    expect(body.awayGaps).toEqual([]);
  });

  // Spec Behaviour 5: a wakeup's cause is the class of the last user entry before it in the away gap
  // that is neither a tool result nor meta; none -> other; other after a ScheduleWakeup or CronCreate
  // call -> scheduled wakeup. One reply request per cause (Ruling 5).
  const causeRows: { name: string; cause: WakeCause; before: string[]; inGap: string[] }[] = [
    { name: 'a task notification arrived', cause: 'task notification', before: [], inGap: [taskNotification(T0 + 30 * SEC, 'toolu_x')] },
    {
      name: 'a meta entry followed the task notification',
      cause: 'task notification',
      before: [],
      inGap: [taskNotification(T0 + 30 * SEC, 'toolu_x'), user({ at: T0 + 40 * SEC, content: 'meta', isMeta: true })],
    },
    {
      name: 'an older log carried the task-notification tag with no origin',
      cause: 'task notification',
      before: [],
      inGap: [user({ at: T0 + 30 * SEC, content: taskNotificationText('toolu_x') })],
    },
    { name: 'a subagent handed back', cause: 'subagent hand-back', before: [], inGap: [user({ at: T0 + 30 * SEC, content: 'result', origin: 'peer' })] },
    {
      name: 'a tool result followed the hand-back',
      cause: 'subagent hand-back',
      before: [],
      inGap: [user({ at: T0 + 30 * SEC, content: 'result', origin: 'peer' }), toolResult(T0 + 40 * SEC, 'toolu_y')],
    },
    {
      name: 'an entry of another origin kind arrived',
      cause: 'other',
      before: [],
      inGap: [user({ at: T0 + 30 * SEC, content: 'continue', origin: 'auto-continuation' })],
    },
    { name: 'a system prompt source arrived', cause: 'other', before: [], inGap: [user({ at: T0 + 30 * SEC, content: 'sys', promptSource: 'system' })] },
    { name: 'no user entry came before it', cause: 'other', before: [], inGap: [] },
    {
      name: 'the session made a ScheduleWakeup call before it',
      cause: 'scheduled wakeup',
      before: [
        assistant({ id: 'msg_0', at: T0 - 10 * SEC, stop: 'tool_use', content: [toolUse('toolu_s', 'ScheduleWakeup', { delaySeconds: 300 })] }),
        toolResult(T0 - 5 * SEC, 'toolu_s'),
      ],
      inGap: [],
    },
    {
      name: 'the session made a CronCreate call before it',
      cause: 'scheduled wakeup',
      before: [
        assistant({ id: 'msg_0', at: T0 - 10 * SEC, stop: 'tool_use', content: [toolUse('toolu_c', 'CronCreate', { cron: '*/5 * * * *' })] }),
        toolResult(T0 - 5 * SEC, 'toolu_c'),
      ],
      inGap: [],
    },
  ];

  it.each(causeRows)('gives a wakeup the cause $cause when $name', async ({ cause, before, inGap }) => {
    const loaded = await loadFixture(
      oneSession(
        ...before,
        assistant({ id: 'msg_1', at: T0, stop: 'end_turn' }),
        ...inGap,
        assistant({ id: 'msg_2', at: T0 + 60 * SEC, stop: 'end_turn' }),
        humanPrompt(T0 + 120 * SEC),
      ),
    );

    const body = await onlySessionDetail(loaded);

    expect(body.awayGaps.map((g) => g.wakeups)).toEqual([[{ ts: T0 + 60 * SEC, cause }]]);
  });

  // Spec Behaviour 7. The away gap runs from T0+3s (end of turn) to T0+120s (typed prompt).
  function busyLog(launch: unknown, beforeGap: string[], inGap: string[]): string[] {
    return [
      humanPrompt(T0),
      assistant({ id: 'msg_1', at: T0 + 1 * SEC, stop: 'tool_use', content: [launch] }),
      toolResult(T0 + 2 * SEC, 'toolu_bg1'),
      ...beforeGap,
      assistant({ id: 'msg_2', at: T0 + 3 * SEC, stop: 'end_turn' }),
      ...inGap,
      assistant({ id: 'msg_3', at: T0 + 64 * SEC, stop: 'end_turn' }),
      humanPrompt(T0 + 120 * SEC),
    ];
  }

  const background = toolUse('toolu_bg1', 'Bash', { command: 'make', run_in_background: true });
  const monitor = toolUse('toolu_bg1', 'Monitor', { command: 'tail' });

  const busyRows: { name: string; lines: string[]; busy: boolean; overlapMs: number }[] = [
    {
      name: 'a run-in-background task notified inside the gap',
      lines: busyLog(background, [], [taskNotification(T0 + 63 * SEC, 'toolu_bg1')]),
      busy: true,
      overlapMs: 60_000,
    },
    {
      name: 'a Monitor task notified inside the gap',
      lines: busyLog(monitor, [], [taskNotification(T0 + 63 * SEC, 'toolu_bg1')]),
      busy: true,
      overlapMs: 60_000,
    },
    {
      name: 'a task still running at the end of the log',
      lines: busyLog(background, [], []),
      busy: true,
      overlapMs: 117_000,
    },
    {
      name: 'a task notified before the gap started',
      lines: busyLog(background, [taskNotification(T0 + 2500, 'toolu_bg1')], []),
      busy: false,
      overlapMs: 0,
    },
  ];

  it.each(busyRows)('marks an away gap busy by background task overlap: $name', async ({ lines, busy, overlapMs }) => {
    const loaded = await loadFixture(oneSession(...lines));

    const body = await onlySessionDetail(loaded);

    expect(body.awayGaps.map((g) => ({ busy: g.busy, overlapMs: g.overlapMs }))).toEqual([{ busy, overlapMs }]);
  });
});

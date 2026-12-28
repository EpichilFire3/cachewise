import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { replayHistory, type ReplayResult, type SettingId, type SettingResult } from '../core/replay';
import type { SessionView } from '../core/sessions';
import { compareOptions } from '../core/verdict';
import type { ReplayResponse } from '../server/app';
import { Replay } from '../ui/screens/Replay';
import { HOUR, loadFixture, oneSession, removeTempDirs, T0 } from './jsonl';
import { textOf } from './liveFixtures';
import { MIN, OPTION_NAMES, policy, PRICES, req, session } from './replayFixtures';
import { requestLine } from './rewriteTotalsFixtures';
import { renderSeeded } from './screens';
import { withBreaks } from './timeAxisRig';
import { costing, responseOf } from './verdictFixtures';

// Spec Behaviour 14 and 15: two settings rows beside the policies, and Behaviour 54 and 56 for how What-if shows them. PRICE: input 1 per million, write
// 5m x1.25, write 1h x2, read x0.1, so a token count over a million is its dollar figure. Re-priced on
// the 1-hour window is the all 1-hour rule: the first request of a timeline cold, a later one warm
// within an hour, reading the smaller prefix. A fork is a session whose first entry is a copy carrying
// forkedFrom, as forkedSessions.test.ts builds one (ledger Ruling C11).

afterEach(async () => {
  vi.useRealTimers();
  await removeTempDirs();
});

const SOURCE_ID = 'source-1';
const FORK_ID = 'fork-1';

/** Entries as a fork's file holds those it copied from its source. */
function copied(lines: string[]): string[] {
  return lines.map((line, i) =>
    JSON.stringify({
      ...(JSON.parse(line) as Record<string, unknown>),
      sessionId: FORK_ID,
      uuid: `copy-uuid-${i}`,
      forkedFrom: { sessionId: SOURCE_ID, messageUuid: `source-uuid-${i}` },
    }),
  );
}

// Main conversation: two 5-minute writes of 100,000, 10 minutes apart.
// Actual 0.125 + 0.125 = 0.25. On 1 hour: cold 0.2, then warm 100,000 read 0.01 = 0.21.
const MAIN = [req('msg_m1', T0, { write5m: 100_000 }), req('msg_m2', T0 + 10 * MIN, { write5m: 100_000 })];

// Subagent run: two 5-minute writes of 50,000, 10 minutes apart.
// Actual 0.0625 + 0.0625 = 0.125. On 1 hour: cold 0.1, then warm 50,000 read 0.005 = 0.105.
const RUN = [req('msg_a1', T0 + MIN, { write5m: 50_000 }), req('msg_a2', T0 + 11 * MIN, { write5m: 50_000 })];

// Fork: one copied request (counts as nothing), then two own 5-minute writes of 20,000, 10 minutes apart.
// Actual 0.025 + 0.025 = 0.05. On 1 hour: cold 0.04, then warm 20,000 read 0.002 = 0.042.
const FORK = [
  ...copied([req('msg_c', T0 - HOUR, { write5m: 7_000 })]),
  req('msg_f1', T0 + 2 * HOUR, { write5m: 20_000 }),
  req('msg_f2', T0 + 2 * HOUR + 10 * MIN, { write5m: 20_000 }),
];

const mainAlone = (): SessionView => session(MAIN, [], 'sess-main');
const mainWithRun = (): SessionView => session(MAIN, [RUN], 'sess-main');
const fork = (): SessionView => session(FORK, [], FORK_ID);

const everything = (): SessionView[] => [mainWithRun(), fork()];

function setting(result: ReplayResult, id: SettingId): SettingResult {
  const found = result.settings.find((s) => s.id === id);
  if (found === undefined) throw new Error(`the replay has no settings row ${id}`);
  return found;
}

const SUBAGENTS_SETTING = '"subagentPromptCacheTtl": "1h"';
const MAIN_SETTING = '"promptCacheTtl": "1h"';
const MIN_VERSION = '2.1.242';
const COVERS = ['subagents', 'forks', 'compaction', 'workflows', 'session titles'];

describe('replayHistory settings rows', () => {
  // subagentsOn1h: main actual + runs and forks on 1 hour; mainOn1h: main on 1 hour + runs and forks actual.
  const totalRows: { history: string; sessions: () => SessionView[]; id: SettingId; point: number }[] = [
    { history: 'a session, its subagent run and a fork', sessions: everything, id: 'subagentsOn1h', point: 0.397 },
    { history: 'a session, its subagent run and a fork', sessions: everything, id: 'mainOn1h', point: 0.385 },
    { history: 'a session and its subagent run', sessions: () => [mainWithRun()], id: 'subagentsOn1h', point: 0.355 },
    { history: 'a session and its subagent run', sessions: () => [mainWithRun()], id: 'mainOn1h', point: 0.335 },
    { history: 'a session and a fork', sessions: () => [mainAlone(), fork()], id: 'subagentsOn1h', point: 0.292 },
    { history: 'a session and a fork', sessions: () => [mainAlone(), fork()], id: 'mainOn1h', point: 0.26 },
    { history: 'one session with no run or fork', sessions: () => [mainAlone()], id: 'subagentsOn1h', point: 0.25 },
    { history: 'one session with no run or fork', sessions: () => [mainAlone()], id: 'mainOn1h', point: 0.21 },
    { history: 'an empty history', sessions: () => [], id: 'subagentsOn1h', point: 0 },
    { history: 'an empty history', sessions: () => [], id: 'mainOn1h', point: 0 },
  ];

  it.each(totalRows)('prices $id at $point for $history', ({ sessions, id, point }) => {
    const result = replayHistory(sessions(), PRICES);

    expect(setting(result, id).total.point).toBeCloseTo(point, 9);
  });

  // 0.21 + 0.105 + 0.042: every timeline on the 1-hour window.
  it('keeps the all 1-hour row at 0.357 for a session, its subagent run and a fork', () => {
    const result = replayHistory(everything(), PRICES);

    expect(policy(result, 'all1h').total.point).toBeCloseTo(0.357, 9);
  });

  // Behaviour 56 names the options.
  const nameRows: { id: keyof typeof OPTION_NAMES; name: string }[] = [
    { id: 'subagentsOn1h', name: '1-hour cache: helpers' },
    { id: 'mainOn1h', name: '1-hour cache: main chat' },
    { id: 'all1h', name: '1-hour cache: everything' },
  ];

  it.each(nameRows)('offers $id as "$name"', ({ id, name }) => {
    const { options } = compareOptions(replayHistory(everything(), PRICES));

    expect(options.find((option) => option.id === id)?.name).toBe(name);
  });

  const settingRows: { id: SettingId; text: string }[] = [
    { id: 'subagentsOn1h', text: SUBAGENTS_SETTING },
    { id: 'mainOn1h', text: MAIN_SETTING },
  ];

  it.each(settingRows)('gives $id the setting text $text', ({ id, text }) => {
    const result = replayHistory(everything(), PRICES);

    expect(setting(result, id).setting).toContain(text);
  });

  const versionRows: { id: SettingId }[] = [{ id: 'subagentsOn1h' }, { id: 'mainOn1h' }];

  it.each(versionRows)('gives $id the minimum Claude Code version 2.1.242', ({ id }) => {
    const result = replayHistory(everything(), PRICES);

    expect(setting(result, id).minVersion).toBe(MIN_VERSION);
  });

  it('says the subagent setting also covers subagents, forks, compaction, workflows and session titles', () => {
    const result = replayHistory(everything(), PRICES);

    const covers = (setting(result, 'subagentsOn1h').covers ?? '').toLowerCase();
    expect(COVERS.filter((bucket) => !covers.includes(bucket))).toEqual([]);
  });
});

describe('GET /api/replay settings', () => {
  it('serves both settings rows', async () => {
    const loaded = await loadFixture(oneSession(requestLine('msg_1', T0, { write5m: 100_000 }), requestLine('msg_2', T0 + 10 * MIN, { write5m: 100_000 })));

    const response = await loaded.app.request('/api/replay');

    const body = (await response.json()) as ReplayResponse;
    expect({ status: response.status, ids: body.replay.settings.map((s) => s.id).sort() }).toEqual({ status: 200, ids: ['mainOn1h', 'subagentsOn1h'] });
  });
});

const NOW = T0 + 3 * HOUR;

/** What a reader sees on What-if over the replay, quotes decoded. */
const screenText = (result: ReplayResult): string => textOf(renderSeeded([[['replay'], responseOf(withBreaks(result))]], createElement(Replay), NOW)).replaceAll('&quot;', '"');

/** The option alone cheaper than what was paid, by 10%. */
const winning = (id: SettingId): string => screenText(costing({ [id]: { cost: 90, written: 4_000_000 } }));

describe('What-if settings', () => {
  it('shows every option by name', () => {
    const text = screenText(replayHistory(everything(), PRICES));

    expect(Object.values(OPTION_NAMES).filter((name) => !text.includes(name))).toEqual([]);
  });

  // Behaviour 54: "a code block titled "How to turn on" holds that option's Claude Code setting".
  const settingRows: { id: SettingId; text: string; other: string }[] = [
    { id: 'subagentsOn1h', text: SUBAGENTS_SETTING, other: MAIN_SETTING },
    { id: 'mainOn1h', text: MAIN_SETTING, other: SUBAGENTS_SETTING },
  ];

  it.each(settingRows)('shows the setting text $text, and not the other one, when $id wins', ({ id, text, other }) => {
    const shown = winning(id);

    expect({ title: shown.includes('how to turn on'), own: shown.includes(text.toLowerCase()), other: shown.includes(other.toLowerCase()) }).toEqual({ title: true, own: true, other: false });
  });

  it('shows the minimum Claude Code version 2.1.242 with the setting', () => {
    expect(winning('mainOn1h')).toContain(MIN_VERSION);
  });

  it('shows what the subagent setting covers when it wins', () => {
    const text = winning('subagentsOn1h');

    expect(COVERS.filter((bucket) => !text.includes(bucket))).toEqual([]);
  });
});

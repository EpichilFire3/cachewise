import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Channel, HookRecord } from '../core/live';
import { NO_INPUTS } from '../core/sessions';
import type { SessionDetailResponse, SessionsResponse } from '../server/app';
import { SessionDetail } from '../ui/screens/SessionDetail';
import { humanPrompt, SEC, T0 } from './jsonl';
import { liveReq, liveSession, SESSION_ID, textOf, WAKE_1H } from './liveFixtures';
import { MIN } from './replayFixtures';
import { NO_REWRITES } from './rewriteTotalsFixtures';
import { renderSeeded } from './screens';

// Ticket #28, Behaviour 16: the session's timeline names the channel that delivered a fired notify, or
// reads "not delivered" with the reason for each channel.

afterEach(() => {
  vi.useRealTimers();
});

const FIRED: HookRecord = {
  kind: 'fired',
  sessionId: SESSION_ID,
  awayStart: T0,
  dueAt: T0 + 50 * MIN,
  at: T0 + 50 * MIN,
  delivered: true,
  tabOpen: false,
  wakeNow: null,
  wakeCold: null,
};

/** The text of the Session detail screen whose timeline holds this one notify. */
function timeline(record: HookRecord): string {
  const view = liveSession([humanPrompt(T0 - SEC), liveReq('msg_1', T0, WAKE_1H, 'end_turn')]);
  const detail: SessionDetailResponse = { ...view, notifies: [record] };
  const sessions: SessionsResponse = {
    logDir: '/logs',
    found: true,
    sessions: [
      {
        id: view.id,
        project: view.project,
        projectPath: view.projectPath,
        title: null,
        startTs: view.startTs,
        requestCount: view.requestCount,
        subagentCount: 0,
        cost: view.cost,
        unpriced: view.unpriced,
        ownCost: view.cost,
        checkedDates: ['2026-11-30'],
        inputs: NO_INPUTS,
        forkedFrom: null,
        coldSince: null,
      },
    ],
    totals: { cost: view.cost, unpriced: view.unpriced, inputs: NO_INPUTS, rewrites: NO_REWRITES },
  };
  return textOf(
    renderSeeded(
      [
        [['sessions'], sessions],
        [['sessions', SESSION_ID], detail],
      ],
      createElement(SessionDetail, { id: SESSION_ID }),
      T0 + 55 * MIN,
    ),
  );
}

describe('SessionDetail notify channel', () => {
  const channels: { channel: Channel; other: Channel }[] = [
    { channel: 'browser', other: 'windows' },
    { channel: 'windows', other: 'browser' },
  ];

  it.each(channels)('names the $channel channel that delivered', ({ channel, other }) => {
    const text = timeline({ ...FIRED, channel });

    expect({ named: text.includes(channel), otherNamed: text.includes(other), failed: text.includes('not delivered') }).toEqual({
      named: true,
      otherNamed: false,
      failed: false,
    });
  });

  // The reasons of the spec's example: "not delivered: no tab open; Windows: PowerShell not found".
  it('reads not delivered with the reason for each channel', () => {
    const text = timeline({
      ...FIRED,
      delivered: false,
      channel: null,
      reasons: { browser: 'no tab open', windows: 'PowerShell not found' },
    });

    expect(['not delivered', 'no tab open', 'powershell not found'].filter((part) => !text.includes(part))).toEqual([]);
  });
});

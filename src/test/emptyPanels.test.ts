import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HookRecord } from '../core/live';
import type { SessionDetailResponse } from '../server/app';
import { SessionDetail } from '../ui/screens/SessionDetail';
import { elementsNamed } from './controlRig';
import { humanPrompt, SEC, T0 } from './jsonl';
import { liveReq, liveSession, SESSION_ID, WAKE_1H, WAKE_5M } from './liveFixtures';
import { MIN } from './replayFixtures';
import { renderSeeded, textIn } from './screens';
import { sessionsResponse } from './themeScreens';

// Ticket #94, spec L1 Behaviour 20: "A panel with nothing to show is not drawn. Given a session with no notification and
// no helper run, when its page is rendered, then no Notifications panel and no helper panel is drawn." A panel is known
// by its heading; each is also looked for on a page that has something to show in it, so the heading is one that exists.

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
  tabOpen: true,
  wakeNow: null,
  wakeCold: null,
};

const HELPER_RUN = [liveReq('msg_a', T0 + 10 * SEC, WAKE_5M, 'end_turn')];

/** The headings on the page of one session with these notifications and helper runs. */
function headingsOf(notifies: HookRecord[], runs: string[][]): string[] {
  const view = liveSession([humanPrompt(T0 - SEC), liveReq('msg_1', T0, WAKE_1H, 'end_turn')], SESSION_ID, runs);
  const detail: SessionDetailResponse = { ...view, notifies };
  const markup = renderSeeded(
    [
      [['sessions'], sessionsResponse()],
      [['sessions', SESSION_ID], detail],
    ],
    createElement(SessionDetail, { id: SESSION_ID }),
    T0 + 55 * MIN,
  );
  return elementsNamed(markup, ['h2', 'h3', 'h4', 'summary']).map(({ whole }) => textIn(whole));
}

const NOTIFICATIONS = /\bnotif/i;
/** "Helper" is the spec's word for what Claude Code calls a subagent. */
const HELPERS = /\bhelper|\bsubagent/i;

describe('a session page', () => {
  it('draws no Notifications panel without a notification', () => {
    const withOne = headingsOf([FIRED], []).filter((heading) => NOTIFICATIONS.test(heading));
    const without = headingsOf([], []).filter((heading) => NOTIFICATIONS.test(heading));

    expect({ withOne: withOne.length > 0, without }).toEqual({ withOne: true, without: [] });
  });

  it('draws no helper panel without a helper run', () => {
    const withOne = headingsOf([], [HELPER_RUN]).filter((heading) => HELPERS.test(heading));
    const without = headingsOf([], []).filter((heading) => HELPERS.test(heading));

    expect({ withOne: withOne.length > 0, without }).toEqual({ withOne: true, without: [] });
  });
});

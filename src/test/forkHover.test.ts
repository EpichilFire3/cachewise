import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ForkSource } from '../core/sessions';
import type { SessionDetailResponse, SessionsResponse } from '../server/app';
import { LiveCard } from '../ui/components/LiveCard';
import { SessionDetail } from '../ui/screens/SessionDetail';
import { Sessions } from '../ui/screens/Sessions';
import { Shell } from '../ui/Shell';
import { T0 } from './jsonl';
import { SESSION_ID } from './liveFixtures';
import { popovers, renderSeeded } from './screens';
import { liveResponse, NOW, WAITING } from './shellFixtures';
import { sessionsResponse, view } from './themeScreens';

// Spec ui-declutter Behaviour 6 (ticket #93), which supersedes the hover of Behaviour 13 and Failure 36: a tooltip
// exists only on a rounded figure, so wherever a fork is named its name opens none.

afterEach(() => {
  vi.useRealTimers();
});

const KNOWN: ForkSource = { id: 'source-1', session: { title: 'Compaction study', project: 'proj-a', startTs: T0 } };
const GONE: ForkSource = { id: 'source-1', session: null };

/** The four places that name a session, each drawing the one session with this fork source. */
const places: Record<string, (fork: ForkSource | null) => string> = {
  Sessions: (fork) => renderSeeded([[['sessions'], forkedSessions(fork)]], createElement(Sessions, { onOpen: () => undefined }), NOW),
  'Session detail': (fork) => {
    const detail: SessionDetailResponse = { ...view, forkedFrom: fork, notifies: [] };
    return renderSeeded(
      [
        [['sessions'], forkedSessions(fork)],
        [['sessions', SESSION_ID], detail],
      ],
      createElement(SessionDetail, { id: SESSION_ID }),
      NOW,
    );
  },
  'the live card': (fork) => renderSeeded([], createElement(LiveCard, { card: { ...WAITING, forkedFrom: fork } }), NOW),
  'the Live now group': (fork) =>
    renderSeeded([[['live'], liveResponse([{ ...WAITING, forkedFrom: fork }])]], createElement(Shell, { route: { name: 'replay' } }), NOW),
};

function forkedSessions(fork: ForkSource | null): SessionsResponse {
  const response = sessionsResponse();
  return { ...response, sessions: response.sessions.map((s) => ({ ...s, forkedFrom: fork })) };
}

describe('fork hover', () => {
  const rows = Object.entries(places).map(([place, markupOf]) => ({ place, markupOf }));

  it.each(rows)('opens no tooltip about a fork of a known source on $place', ({ markupOf }) => {
    expect(popovers(markupOf(KNOWN)).filter((h) => /forked|compaction study/i.test(h))).toEqual([]);
  });

  it.each(rows)('opens no tooltip about a fork whose source is gone on $place', ({ markupOf }) => {
    expect(popovers(markupOf(GONE)).filter((h) => /forked|no longer in the log folder/i.test(h))).toEqual([]);
  });

  it.each(rows)('says nothing of a fork on $place for a session that is no fork', ({ markupOf }) => {
    expect(popovers(markupOf(null)).filter((h) => h.includes('forked from'))).toEqual([]);
  });
});

import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ForkSource } from '../core/sessions';
import type { SessionDetailResponse, SessionsResponse } from '../server/app';
import { LiveCard } from '../ui/components/LiveCard';
import { forkTip } from '../ui/lib/format';
import { SessionDetail } from '../ui/screens/SessionDetail';
import { Sessions } from '../ui/screens/Sessions';
import { Shell } from '../ui/Shell';
import { T0 } from './jsonl';
import { SESSION_ID } from './liveFixtures';
import { popovers, renderSeeded } from './screens';
import { liveResponse, NOW, WAITING } from './shellFixtures';
import { sessionsResponse, view } from './themeScreens';

// Spec Behaviour 13 and Failure 36: wherever a fork is named, its name hover says which session it was
// forked from, by the title rule every session is named with, or that the source is no longer in the
// log folder.

afterEach(() => {
  vi.useRealTimers();
});

const KNOWN: ForkSource = { id: 'source-1', session: { title: 'Compaction study', project: 'proj-a', startTs: T0 } };
const UNTITLED: ForkSource = { id: 'source-1', session: { title: null, project: 'proj-a', startTs: null } };
const GONE: ForkSource = { id: 'source-1', session: null };

const KNOWN_TIP = 'forked from Compaction study';
const GONE_TIP = 'forked from a session no longer in the log folder';

describe('forkTip', () => {
  const rows: { name: string; fork: ForkSource; tip: string }[] = [
    { name: 'a titled source', fork: KNOWN, tip: KNOWN_TIP },
    { name: 'a source with no title and no start, named by its project', fork: UNTITLED, tip: 'forked from proj-a' },
    { name: 'a source not in the log folder', fork: GONE, tip: GONE_TIP },
  ];

  it.each(rows)('says $tip for $name', ({ fork, tip }) => {
    expect(forkTip(fork)).toContain(tip);
  });

  it('says nothing of a fork for a session that is no fork', () => {
    expect(forkTip(null)).not.toContain('forked');
  });
});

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

// Behaviour 16: in Regular the name's hover is a popover; the native title tooltip is not used for it.
describe('fork hover', () => {
  const rows = Object.entries(places).map(([place, markupOf]) => ({ place, markupOf }));

  it.each(rows)('names the source on $place', ({ markupOf }) => {
    expect(popovers(markupOf(KNOWN)).filter((h) => h.includes(KNOWN_TIP))).not.toEqual([]);
  });

  it.each(rows)('says the source is no longer in the log folder on $place', ({ markupOf }) => {
    expect(popovers(markupOf(GONE)).filter((h) => h.includes(GONE_TIP))).not.toEqual([]);
  });

  it.each(rows)('says nothing of a fork on $place for a session that is no fork', ({ markupOf }) => {
    expect(popovers(markupOf(null)).filter((h) => h.includes('forked from'))).toEqual([]);
  });
});

import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NO_MONEY } from '../core/pricing';
import { NO_INPUTS } from '../core/sessions';
import type { SessionsResponse } from '../server/app';
import { LineChart } from '../ui/components/LineChart';
import { Live } from '../ui/screens/Live';
import { LiveSettings } from '../ui/screens/LiveSettings';
import { SessionDetail } from '../ui/screens/SessionDetail';
import { Sessions } from '../ui/screens/Sessions';
import { humanPrompt, SEC, T0 } from './jsonl';
import { fakeNotification, liveReq, liveSession, textOf, WAKE_1H } from './liveFixtures';
import { MIN } from './replayFixtures';
import { NO_REWRITES } from './rewriteTotalsFixtures';
import { renderSeeded } from './screens';

// Spec Behaviour 7: the paragraphs that say a screen is loading carry role "status" (their text is not
// in the bundle, Ruling 13; Replay and Settings props are not in the bundle, Ruling 15). Failure 35:
// with the history found and zero sessions, the Sessions screen shows "No sessions in the log folder
// yet." in place of the table. Failure 36: a chart given nothing to draw shows "Nothing to draw yet."
// and draws no chart; the example is the line chart given no series. Screens are rendered with an empty query cache (loading) or with ['sessions']
// seeded, the clock pinned.

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const NOW = T0 + 2 * MIN;

describe('loading state', () => {
  const screens: { name: string; screen: () => ReactElement }[] = [
    { name: 'Live', screen: () => createElement(Live) },
    { name: 'Sessions', screen: () => createElement(Sessions, { onOpen: () => undefined }) },
    { name: 'Session detail', screen: () => createElement(SessionDetail, { id: 'sess-1' }) },
    {
      name: 'Live settings',
      screen: () => {
        fakeNotification('default');
        return createElement(LiveSettings);
      },
    },
  ];

  it.each(screens)('marks the loading paragraph of the $name screen with role status', ({ screen }) => {
    const markup = renderSeeded([], screen(), NOW);

    expect(markup).toMatch(/<p\b[^>]*\srole="status"[^>]*>/);
  });
});

/** GET /api/sessions with the log folder found and no session in it. */
function emptyHistory(): SessionsResponse {
  const view = liveSession([humanPrompt(T0 - SEC), liveReq('msg_1', T0, WAKE_1H, 'end_turn')]);
  return { logDir: '/logs', found: true, sessions: [], totals: { cost: NO_MONEY, unpriced: view.unpriced, inputs: NO_INPUTS, rewrites: NO_REWRITES } };
}

function zeroSessionsMarkup(): string {
  return renderSeeded([[['sessions'], emptyHistory()]], createElement(Sessions, { onOpen: () => undefined }), NOW);
}

describe('Sessions zero state', () => {
  it('shows No sessions in the log folder yet. when the history holds zero sessions', () => {
    expect(textOf(zeroSessionsMarkup())).toContain('no sessions in the log folder yet.');
  });

  it('draws no table when the history holds zero sessions', () => {
    expect(zeroSessionsMarkup()).not.toContain('<table');
  });
});

/** A line chart given no series: the state in which a chart has nothing to draw. */
function emptyChartMarkup(): string {
  return renderToStaticMarkup(createElement(LineChart, { title: 'Empty', series: [], formatX: (x: number) => `${x}`, formatY: (y: number) => `${y}` }));
}

describe('a chart with nothing to draw', () => {
  it('shows Nothing to draw yet. for a chart with no series', () => {
    expect(textOf(emptyChartMarkup())).toContain('nothing to draw yet.');
  });

  it('draws no chart for no series', () => {
    expect(emptyChartMarkup()).not.toContain('<svg');
  });
});

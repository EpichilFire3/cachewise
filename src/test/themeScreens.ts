import { createElement } from 'react';
import { buildLiveCards, type LiveCard } from '../core/live';
import { NO_INPUTS } from '../core/sessions';
import type { SessionDetailResponse, SessionsResponse } from '../server/app';
import { Live } from '../ui/screens/Live';
import { routeFragment } from '../ui/lib/route';
import { SessionDetail } from '../ui/screens/SessionDetail';
import { Sessions } from '../ui/screens/Sessions';
import { humanPrompt, SEC, T0 } from './jsonl';
import { ctxAt, liveReq, liveSession, NO_ADVICE, SESSION_ID, textOf, WAKE_1H } from './liveFixtures';
import { MIN } from './replayFixtures';
import { NO_REWRITES } from './rewriteTotalsFixtures';
import { renderSeeded } from './screens';
import { liveResponse } from './shellFixtures';
import { attrOf, buttonsIn, elementOf, type El } from './theme';

// The Sessions screen, the session detail and the Live screen over one fixed session, for the theme
// tests that match rendered markup against the stylesheet, and the readers that find a button or the
// session's name link in that markup. Unlike sessionsMarkup and detailMarkup of screens.ts, these render a literal response, not a
// loaded log folder. renderSeeded pins the clock, so each caller restores real timers in its own afterEach.

export const NOW = T0 + 2 * MIN;

/** One session waiting for the user: a human prompt and an end-turn reply that wrote the 1h cache. */
export const view = liveSession([humanPrompt(T0 - SEC), liveReq('msg_1', T0, WAKE_1H, 'end_turn')]);

/** What GET /api/sessions serves for the one session. */
export function sessionsResponse(): SessionsResponse {
  return {
    logDir: '/logs',
    found: true,
    sessions: [
      {
        id: view.id,
        project: view.project,
        projectPath: view.projectPath,
        title: null,
        startTs: view.startTs,
        forkedFrom: null,
        coldSince: null,
        requestCount: view.requestCount,
        subagentCount: 0,
        cost: view.cost,
        unpriced: view.unpriced,
        ownCost: view.cost,
        checkedDates: ['2026-11-30'],
        inputs: NO_INPUTS,
      },
    ],
    totals: { cost: view.cost, unpriced: view.unpriced, inputs: NO_INPUTS, rewrites: NO_REWRITES },
  };
}

export function sessionsMarkup(): string {
  return renderSeeded([[['sessions'], sessionsResponse()]], createElement(Sessions), NOW);
}

/** Where the session's name link starts in the Sessions markup, found by its address; -1 when no link has it. */
export function nameLinkAt(markup: string): number {
  const address = routeFragment({ name: 'session', id: view.id });
  return [...markup.matchAll(/<a\b[^>]*>/g)].find((m) => attrOf(m[0], 'href') === address)?.index ?? -1;
}

export function detailMarkup(): string {
  const detail: SessionDetailResponse = { ...view, notifies: [] };
  return renderSeeded(
    [
      [['sessions'], sessionsResponse()],
      [['sessions', SESSION_ID], detail],
    ],
    createElement(SessionDetail, { id: SESSION_ID }),
    NOW,
  );
}

/** The live card of the one session, waiting, with a notify due in 3:40, so it shows the Cancel notify button. */
export function liveCard(): LiveCard {
  const [card] = buildLiveCards([view], { [SESSION_ID]: NOW - MIN }, ctxAt(NOW, NO_ADVICE, { [SESSION_ID]: NOW + 3 * MIN + 40 * SEC }));
  if (card === undefined) throw new Error('the fixture session is not live');
  return card;
}

/** The Live screen over that one card. */
export function liveMarkup(): string {
  return renderSeeded([[['live'], liveResponse([liveCard()])]], createElement(Live), NOW);
}

/** The opening tag of the first button whose text contains the phrase. */
export function buttonWith(markup: string, phrase: string): El {
  return elementOf(buttonsIn(markup).find((b) => textOf(b.inner).includes(phrase))?.tag ?? '');
}

/** The opening tag of the first button inside a cell of the given kind (td or th). */
export function buttonInCell(markup: string, cell: 'td' | 'th'): El {
  const inCell = buttonsIn(markup).find((b) => [...markup.slice(0, b.index).matchAll(/<(td|th)[\s>]/g)].at(-1)?.[1] === cell);
  return elementOf(inCell?.tag ?? '');
}

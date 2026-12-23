import { buildLiveCards, type LiveCard } from '../core/live';
import type { LiveResponse } from '../server/liveRoutes';
import type { LiveSettings as Settings } from '../server/liveSettings';
import { humanPrompt, SEC, T0 } from './jsonl';
import { ctxAt, liveReq, liveSession, WAKE_1H } from './liveFixtures';
import { MIN } from './replayFixtures';

// The live state the shell tests seed (shellMarkup.test.ts and shellStylesheet.test.ts): the pinned
// clock, the settings and hook snippet of a live response, and live cards built from one transcript.

export const NOW = T0 + 2 * MIN;

const SNIPPET = JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'true' }] }] } });
const SNIPPET_POWERSHELL = JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'exit 0' }] }] } });
const STATUS_LINE_SNIPPET = JSON.stringify({ statusLine: { type: 'command', command: 'true' } });
const SETTINGS: Settings = { hookRoute: false, notifyOn: true, notifyBeforeMinutes: 10, notifyChannel: 'browser', rewriteAlerts: true, notifyOnSince: T0 - MIN };

export function liveResponse(cards: LiveCard[], justCold: LiveCard[] = []): LiveResponse {
  return {
    logDir: '/logs',
    found: true,
    now: NOW,
    cards,
    justCold,
    settings: SETTINGS,
    receipts: { startedAt: T0, hook: null, statusLine: null, firstHookAt: null, firstStatusLineAt: null },
    hookSnippet: SNIPPET,
    hookSnippetPowerShell: SNIPPET_POWERSHELL,
    statusLineSnippet: STATUS_LINE_SNIPPET,
  };
}

/** A live card built from one transcript; `stop` and `now` give it the working, waiting or cold state. */
export function cardAt(stop: string, now: number): LiveCard {
  const view = liveSession([humanPrompt(T0 - SEC), liveReq('msg_1', T0, WAKE_1H, stop)]);
  const [card] = buildLiveCards([view], { 'sess-1': now - MIN }, ctxAt(now));
  if (card === undefined) throw new Error('the fixture session is not live');
  return card;
}

/** An end-turn stop at NOW: a session waiting for the user. */
export const WAITING = cardAt('end_turn', NOW);

/** A live session with its own id and title, in the state of `base`. */
export function live(id: string, title: string, base: LiveCard = WAITING): LiveCard {
  return { ...base, sessionId: id, title };
}

export const THREE = [live('live-a', 'Alpha'), live('live-b', 'Bravo'), live('live-c', 'Charlie')];

import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildLiveCards, type LiveCard as Card } from '../core/live';
import type { ReplayResponse, SessionDetailResponse, SessionsResponse } from '../server/app';
import { LiveCard } from '../ui/components/LiveCard';
import { Replay } from '../ui/screens/Replay';
import { SessionDetail } from '../ui/screens/SessionDetail';
import { Sessions } from '../ui/screens/Sessions';
import { detailPath, getJson, HOUR, humanPrompt, loadFixture, oneSession, removeTempDirs, SEC, T0, type Loaded } from './jsonl';
import { ctxAt, liveSession, SESSION_ID, WAKE_1H } from './liveFixtures';
import { modelLine } from './modelLines';
import { MIN } from './replayFixtures';
import { renderSeeded } from './screens';

// Ticket #18, criterion 3: given a session whose requests carry a built-in model id ("constructor",
// "toString", "__proto__") or a model that is not a string (an object, a number), the Sessions screen,
// the session detail, the Replay screen and a live card each draw without throwing. The screens are
// rendered to markup over what the routes serve, with their React Query keys seeded and the clock pinned.

afterEach(async () => {
  vi.useRealTimers();
  await removeTempDirs();
});

const ROWS: { name: string; model: unknown }[] = [
  { name: 'the model id constructor', model: 'constructor' },
  { name: 'the model id toString', model: 'toString' },
  { name: 'the model id __proto__', model: '__proto__' },
  { name: 'the model id hasOwnProperty', model: 'hasOwnProperty' },
  { name: 'an object model', model: { id: 'model-r' } },
  { name: 'a number model', model: 42 },
];

const SCREEN_NOW = T0 + HOUR;

/** Two end-of-turn replies under the model, the second after a 10-minute away gap. */
function fixture(model: unknown) {
  return oneSession(
    humanPrompt(T0 - SEC),
    modelLine('msg_1', T0, model, { input: 10, write1h: 1_000, output: 5 }, 'end_turn'),
    humanPrompt(T0 + 10 * MIN),
    modelLine('msg_2', T0 + 10 * MIN + SEC, model, { read: 1_000, output: 5 }, 'end_turn'),
  );
}

function onlyId(loaded: Loaded): string {
  const found = loaded.history.sessions[0];
  if (found === undefined) throw new Error('the fixture has no session');
  return found.id;
}

describe('Sessions screen', () => {
  it.each(ROWS)('draws a session with $name without throwing', async ({ model }) => {
    const loaded = await loadFixture(fixture(model));
    const sessions = await getJson<SessionsResponse>(loaded.app, '/api/sessions');

    expect(() => renderSeeded([[['sessions'], sessions]], createElement(Sessions, { onOpen: () => undefined }), SCREEN_NOW)).not.toThrow();
  });
});

describe('Session detail screen', () => {
  it.each(ROWS)('draws a session with $name without throwing', async ({ model }) => {
    const loaded = await loadFixture(fixture(model));
    const id = onlyId(loaded);
    const sessions = await getJson<SessionsResponse>(loaded.app, '/api/sessions');
    const detail = await getJson<SessionDetailResponse>(loaded.app, detailPath(id));

    expect(() =>
      renderSeeded(
        [
          [['sessions'], sessions],
          [['sessions', id], detail],
        ],
        createElement(SessionDetail, { id, onBack: () => undefined }),
        SCREEN_NOW,
      ),
    ).not.toThrow();
  });
});

describe('Replay screen', () => {
  it.each(ROWS)('draws a history with $name without throwing', async ({ model }) => {
    const loaded = await loadFixture(fixture(model));
    const response = await getJson<ReplayResponse>(loaded.app, '/api/replay');

    expect(() => renderSeeded([[['replay'], response]], createElement(Replay), SCREEN_NOW)).not.toThrow();
  });
});

const LIVE_NOW = T0 + 2 * MIN;

/** A card waiting for the user since T0, whose last request, a 1-hour write, carries the model. */
function waitingCard(model: unknown): Card {
  const view = liveSession([humanPrompt(T0 - SEC), modelLine('msg_1', T0, model, WAKE_1H, 'end_turn')]);
  const [card] = buildLiveCards([view], { [SESSION_ID]: LIVE_NOW - MIN }, ctxAt(LIVE_NOW));
  if (card === undefined) throw new Error('the fixture session is not live');
  return card;
}

describe('LiveCard', () => {
  it.each(ROWS)('draws a card whose last request has $name without throwing', ({ model }) => {
    const card = waitingCard(model);

    expect(() => renderSeeded([], createElement(LiveCard, { card }), LIVE_NOW)).not.toThrow();
  });
});

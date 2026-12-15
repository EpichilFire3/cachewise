import { createElement } from 'react';
import { vi } from 'vitest';
import type { LiveResponse } from '../server/liveRoutes';
import { parsePatch } from '../server/liveSettings';
import { elementsIn, type FakeElement, openPage } from './fakePage';
import { liveResponse, NOW } from './shellFixtures';

// Mounts the hook settings and works their minutes field as a person does, on the fake page of
// fakePage.ts. React, React Query, the screen and the reading of a settings change are the real ones; the
// answers come from a stand-in server that keeps one settings object. Two rules of a browser carry the
// tests: a key goes to the focused element only, and an element taken off the page loses the focus.

/** Between two keys of one number: a person's typing. */
const KEY_GAP = 150;

export interface MinutesField {
  /** Selects all of the field's text and types over it, one key at a time, as long as the field has the focus. */
  typeOver: (number: string) => Promise<void>;
  arrowUp: () => Promise<void>;
  /** Waits well past any pause a save may wait for. */
  rest: () => Promise<void>;
  leave: () => Promise<void>;
  /** Another tab saves this M; the event stream brings it to this one. */
  saveElsewhere: (minutes: number) => Promise<void>;
  state: () => { shown: string; focused: boolean };
  saved: () => number;
  /** Every M this tab asked the server to save, in order. */
  sent: () => number[];
  /** Lets the oldest save still waiting for its answer have it; only for a server that holds its answers. */
  answer: () => Promise<void>;
  /** Closes the screen and nothing else: the page, the server and the clock go on. */
  close: () => Promise<void>;
  unmount: () => void;
}

/**
 * The hook settings over a server that has `minutes` saved, with the minutes field clicked into when `focused`.
 * A server that holds its answers saves at once, and answers a save only when `answer` is called.
 */
export async function mountMinutesField(minutes: number, focused = true, holdsAnswers = false): Promise<MinutesField> {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'], now: NOW });

  const base = liveResponse([]);
  let live: LiveResponse = { ...base, settings: { ...base.settings, notifyBeforeMinutes: minutes } };
  const sent: number[] = [];
  const held: (() => void)[] = [];
  vi.stubGlobal('fetch',(path: string, init?: RequestInit) => {
    if (init?.method !== 'PUT') return Promise.resolve(Response.json(path === '/api/live' ? live : {}));
    const patch = parsePatch(JSON.parse(String(init.body)));
    if (patch?.notifyBeforeMinutes !== undefined) sent.push(patch.notifyBeforeMinutes);
    if (patch) live = { ...live, settings: { ...live.settings, ...patch } };
    // Written now, so an answer that comes late still tells of the settings as this save left them.
    const answer = Response.json(patch ? live.settings : {}, { status: patch ? 200 : 400 });
    if (!holdsAnswers) return Promise.resolve(answer);
    return new Promise<Response>((resolve) => {
      held.push(() => resolve(answer));
    });
  });

  const { page, createRoot, QueryClient, QueryClientProvider } = await openPage();
  const { LiveSettings } = await import('../ui/screens/LiveSettings');

  const run = async (ms: number) => {
    await vi.advanceTimersByTimeAsync(ms);
    // React draws in an immediate, which the faked clock leaves real.
    await new Promise((resolve) => setImmediate(resolve));
  };
  const client = new QueryClient();
  client.setQueryData(['live'], live);
  const container: unknown = page.body.appendChild(page.createElement('div'));
  const root = createRoot(container as HTMLElement);
  root.render(createElement(QueryClientProvider, { client }, createElement(LiveSettings)));
  await run(KEY_GAP);

  const field = (): FakeElement => {
    const found = elementsIn(page).find((element) => element.type === 'number');
    if (!found) throw new Error('the hook settings show no number field');
    return found;
  };
  const isFocused = () => page.activeElement === field();
  const press = async (key: string, next: (text: string) => string) => {
    if (isFocused()) {
      field().fire('keydown', key);
      field().edit(next);
      if (key === 'ArrowUp') field().fire('change');
      field().fire('keyup', key);
    }
    await run(KEY_GAP);
  };
  if (focused) {
    page.activeElement = field();
    field().fire('focusin');
  }

  return {
    typeOver: async (number) => {
      for (const [i, key] of [...number].entries()) await press(key, (text) => (i === 0 ? key : text + key));
    },
    arrowUp: () => press('ArrowUp', (text) => String(Number(text) + 1)),
    rest: () => run(10_000),
    leave: async () => {
      if (isFocused()) {
        page.activeElement = page.body;
        field().fire('change');
        field().fire('focusout');
      }
      await run(10_000);
    },
    saveElsewhere: async (other) => {
      live = { ...live, settings: { ...live.settings, notifyBeforeMinutes: other } };
      client.setQueryData(['live'], live);
      await run(KEY_GAP);
    },
    state: () => ({ shown: field().value, focused: isFocused() }),
    saved: () => live.settings.notifyBeforeMinutes,
    sent: () => sent,
    answer: async () => {
      const release = held.shift();
      if (!release) throw new Error('no save is waiting for its answer');
      release();
      await run(KEY_GAP);
    },
    close: async () => {
      root.unmount();
      await run(KEY_GAP);
    },
    unmount: () => {
      root.unmount();
      client.clear();
    },
  };
}

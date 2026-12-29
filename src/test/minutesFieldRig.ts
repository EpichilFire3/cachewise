import { createElement } from 'react';
import { vi } from 'vitest';
import type { LiveResponse } from '../server/liveRoutes';
import { parsePatch } from '../server/liveSettings';
import { closeTree, norm } from './detailsRig';
import { elementsIn, type FakeDocument, FakeElement, openPage } from './fakePage';
import { liveResponse, NOW } from './shellFixtures';

// Mounts the live settings and works their "Lead time" select (spec ui-declutter-and-cache-actions Behaviour 65) as
// a person does, on the fake page of fakePage.ts. React, React Query, the screen and the reading of a settings
// change are the real ones; the answers come from a stand-in server that keeps one settings object and, as the real
// one does through its event stream, brings each saved state to the page. Two rules of a browser carry the tests: a
// select has one option chosen at a time, and an element taken off the page loses the focus.

/** Between two acts of a person. */
const ACT_GAP = 150;

export interface MinutesField {
  /** The text of every option, in order. */
  options: () => string[];
  /** Chooses the option with this text. */
  choose: (option: string) => Promise<void>;
  /** Waits well past any pause a save may wait for. */
  rest: () => Promise<void>;
  /** Another tab saves this M; the event stream brings it to this one. */
  saveElsewhere: (minutes: number) => Promise<void>;
  /** The text of the chosen option, and whether the select has the focus. */
  state: () => { shown: string; focused: boolean };
  saved: () => number;
  /** Every M this tab asked the server to save, in order. */
  sent: () => number[];
  /** Lets every save still waiting for its answer have it, the oldest first; only for a server that holds its answers. */
  answerAll: () => Promise<void>;
  /** Closes the screen and nothing else: the page, the server and the clock go on. */
  close: () => Promise<void>;
  /** Unmounts the screen, drops its queries and resolves once nothing is left to run. */
  unmount: () => Promise<void>;
}

const optionsOf = (select: FakeElement): FakeElement[] => elementsIn(select).filter((element) => element.nodeName === 'OPTION');

/** A browser's select and option, which the fake page lacks: one chosen option, whose value is the select's. */
function withSelects(page: FakeDocument): void {
  const create = page.createElement.bind(page);
  page.createElement = (tag) => {
    const element = create(tag);
    if (element.nodeName === 'OPTION') {
      let chosen = false;
      Object.defineProperties(element, {
        value: { configurable: true, get: () => String(element.getAttribute('value') ?? element.textContent), set: (value: string) => element.setAttribute('value', value) },
        selected: {
          configurable: true,
          get: () => chosen,
          set: (next: boolean) => {
            if (next && element.parentNode instanceof FakeElement) for (const other of optionsOf(element.parentNode)) if (other !== element) other.selected = false;
            chosen = next;
          },
        },
      });
    }
    if (element.nodeName === 'SELECT') {
      Object.defineProperty(element, 'value', {
        configurable: true,
        get: () => optionsOf(element).find((option) => option.selected)?.value ?? '',
        set: (value: string) => {
          for (const option of optionsOf(element)) option.selected = option.value === value;
        },
      });
    }
    return element;
  };
}

/**
 * The live settings over a server that has `minutes` saved, the focus on the select. A server that holds its
 * answers saves at once, and answers a save only when `answerAll` is called.
 */
export async function mountMinutesField(minutes: number, holdsAnswers = false): Promise<MinutesField> {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'], now: NOW });

  const base = liveResponse([]);
  let live: LiveResponse = { ...base, settings: { ...base.settings, notifyBeforeMinutes: minutes } };
  const sent: number[] = [];
  const held: (() => void)[] = [];

  const { page, createRoot, QueryClient, QueryClientProvider } = await openPage();
  withSelects(page);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  vi.stubGlobal('fetch', (path: string, init?: RequestInit) => {
    if (init?.method !== 'PUT') return Promise.resolve(path === '/api/live' ? Response.json(live) : Response.json({ error: 'qx7' }, { status: 500 }));
    const patch = parsePatch(JSON.parse(String(init.body)));
    if (patch?.notifyBeforeMinutes !== undefined) sent.push(patch.notifyBeforeMinutes);
    if (patch) {
      const next: LiveResponse = { ...live, settings: { ...live.settings, ...patch } };
      live = next;
      setTimeout(() => client.setQueryData(['live'], next), 1);
    }
    // Written now, so an answer that comes late still tells of the settings as this save left them.
    const answer = Response.json(patch ? live.settings : {}, { status: patch ? 200 : 400 });
    if (!holdsAnswers) return Promise.resolve(answer);
    return new Promise<Response>((resolve) => {
      held.push(() => resolve(answer));
    });
  });

  const { LiveSettings } = await import('../ui/screens/LiveSettings');

  const run = async (ms: number) => {
    await vi.advanceTimersByTimeAsync(ms);
    // React draws in an immediate, which the faked clock leaves real.
    await new Promise((resolve) => setImmediate(resolve));
  };
  client.setQueryData(['live'], live);
  const container: unknown = page.body.appendChild(page.createElement('div'));
  const root = createRoot(container as HTMLElement);
  root.render(createElement(QueryClientProvider, { client }, createElement(LiveSettings)));
  await run(ACT_GAP);

  const field = (): FakeElement => {
    const all = elementsIn(page);
    const label = all.find((element) => element.nodeName === 'LABEL' && norm(element.textContent).startsWith('lead time'));
    if (!label) throw new Error('the live settings show no label "Lead time"');
    const id = label.getAttribute('for');
    const found = (id === null ? elementsIn(label) : all).find((element) => element.nodeName === 'SELECT' && (id === null || element.getAttribute('id') === id));
    if (!found) throw new Error('the label "Lead time" names no select');
    return found;
  };
  field().focus();

  return {
    options: () => optionsOf(field()).map((option) => option.textContent),
    choose: async (text) => {
      const select = field();
      const picked = optionsOf(select).find((option) => option.textContent === text);
      if (!picked) throw new Error(`the lead time offers no ${text}`);
      picked.selected = true;
      select.fire('input');
      select.fire('change');
      await run(ACT_GAP);
    },
    rest: () => run(10_000),
    saveElsewhere: async (other) => {
      live = { ...live, settings: { ...live.settings, notifyBeforeMinutes: other } };
      client.setQueryData(['live'], live);
      await run(ACT_GAP);
    },
    state: () => {
      const select = field();
      return { shown: optionsOf(select).find((option) => option.selected)?.textContent ?? '', focused: page.activeElement === select };
    },
    saved: () => live.settings.notifyBeforeMinutes,
    sent: () => sent,
    answerAll: async () => {
      if (held.length === 0) throw new Error('no save is waiting for its answer');
      // An answer may let the next save go out, which then waits too.
      for (let release = held.shift(); release !== undefined; release = held.shift()) {
        release();
        await run(ACT_GAP);
      }
    },
    close: async () => {
      root.unmount();
      await run(ACT_GAP);
    },
    unmount: () => closeTree(() => root.unmount(), client),
  };
}

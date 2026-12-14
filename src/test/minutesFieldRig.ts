import { createElement } from 'react';
import { vi } from 'vitest';
import type { LiveResponse } from '../server/liveRoutes';
import { parsePatch } from '../server/liveSettings';
import { liveResponse, NOW } from './shellFixtures';

// Mounts the hook settings and works their minutes field as a person does. The suite has no browser, so
// the page is faked: a tree React can write to, events that pass down and up it, and one focused element.
// React, React Query, the screen and the reading of a settings change are the real ones; the answers come
// from a stand-in server that keeps one settings object. Two rules of a browser carry the tests: a key
// goes to the focused element only, and an element taken off the page loses the focus.

/** Between two keys of one number: a person's typing. */
const KEY_GAP = 150;

interface FakeEvent {
  type: string;
  target: FakeNode;
  key?: string;
  bubbles: boolean;
  timeStamp: number;
  preventDefault: () => void;
  stopPropagation: () => void;
}

type Listener = (event: FakeEvent) => void;

class FakeNode {
  parentNode: FakeNode | null = null;
  childNodes: FakeNode[] = [];
  nodeValue: string | null = null;
  readonly listeners: { type: string; listener: Listener; capture: boolean }[] = [];
  constructor(
    readonly nodeType: number,
    readonly nodeName: string,
    readonly ownerDocument: FakeDocument | null,
  ) {}
  get firstChild(): FakeNode | null {
    return this.childNodes[0] ?? null;
  }
  get lastChild(): FakeNode | null {
    return this.childNodes.at(-1) ?? null;
  }
  set textContent(text: string) {
    for (const child of [...this.childNodes]) this.removeChild(child);
    if (text !== '' && this.ownerDocument) this.appendChild(this.ownerDocument.createTextNode(text));
  }
  contains(node: FakeNode | null): boolean {
    return node !== null && (node === this || this.contains(node.parentNode));
  }
  appendChild(child: FakeNode): FakeNode {
    return this.insertBefore(child, null);
  }
  insertBefore(child: FakeNode, before: FakeNode | null): FakeNode {
    child.parentNode?.removeChild(child);
    this.childNodes.splice(before ? this.childNodes.indexOf(before) : this.childNodes.length, 0, child);
    child.parentNode = this;
    return child;
  }
  removeChild(child: FakeNode): FakeNode {
    const page = this.ownerDocument;
    if (page && child.contains(page.activeElement)) page.activeElement = page.body;
    this.childNodes.splice(this.childNodes.indexOf(child), 1);
    child.parentNode = null;
    return child;
  }
  addEventListener(type: string, listener: Listener, options?: boolean | { capture?: boolean }): void {
    this.listeners.push({ type, listener, capture: typeof options === 'object' ? options.capture === true : options === true });
  }
  removeEventListener(type: string, listener: Listener): void {
    const at = this.listeners.findIndex((l) => l.type === type && l.listener === listener);
    if (at >= 0) this.listeners.splice(at, 1);
  }
  fire(type: string, key?: string): void {
    const event: FakeEvent = { type, target: this, key, bubbles: true, timeStamp: Date.now(), preventDefault: () => undefined, stopPropagation: () => undefined };
    const path: FakeNode[] = [];
    for (let node: FakeNode | null = this; node; node = node.parentNode) path.push(node);
    for (const [nodes, capture] of [[path.toReversed(), true], [path, false]] as const) {
      const called = nodes.flatMap((node) => node.listeners).filter((l) => l.type === type && l.capture === capture);
      for (const { listener } of called) listener(event);
    }
  }
  find(matches: (element: FakeElement) => boolean): FakeElement | undefined {
    if (this instanceof FakeElement && matches(this)) return this;
    for (const child of this.childNodes) {
      const found = child.find(matches);
      if (found) return found;
    }
    return undefined;
  }
}

class FakeElement extends FakeNode {
  readonly namespaceURI = 'http://www.w3.org/1999/xhtml';
  readonly style = {};
  type = '';
  name = '';
  checked = false;
  selected = false;
  defaultValue = '';
  #typed = '';
  get tagName(): string {
    return this.nodeName;
  }
  get options(): FakeNode[] {
    return this.childNodes;
  }
  // React puts an accessor of its own over this one and learns of typing by comparing the two. A number
  // half typed, "2.", reads 2 in Chromium.
  get value(): string {
    return this.#typed.replace(/\.$/, '');
  }
  set value(value: string) {
    this.#typed = value;
  }
  get valueAsNumber(): number {
    return this.value === '' ? Number.NaN : Number(this.value);
  }
  setAttribute(): void {}
  removeAttribute(): void {}
  /** What the person's key does to the field's text, with the event a browser sends for it. */
  edit(next: (text: string) => string): void {
    this.#typed = next(this.#typed);
    this.fire('input');
  }
}

class FakeDocument extends FakeNode {
  readonly oninput = null;
  readonly defaultView = globalThis;
  readonly documentElement: FakeElement;
  readonly body: FakeElement;
  activeElement: FakeNode;
  constructor() {
    super(9, '#document', null);
    this.documentElement = this.createElement('html');
    this.body = this.createElement('body');
    this.appendChild(this.documentElement);
    this.documentElement.appendChild(this.body);
    this.activeElement = this.body;
  }
  createElement(tag: string): FakeElement {
    return new FakeElement(1, tag.toUpperCase(), this);
  }
  createTextNode(text: string): FakeNode {
    const node = new FakeNode(3, '#text', this);
    node.nodeValue = text;
    return node;
  }
}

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
  const page = new FakeDocument();
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('document', page);
  vi.stubGlobal('HTMLIFrameElement', class {});
  vi.stubGlobal('getSelection', () => ({ anchorNode: null, anchorOffset: 0, focusNode: null, focusOffset: 0 }));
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

  // React looks for a page once, when it loads, so it loads after the page is in place.
  const { createRoot } = await import('react-dom/client');
  const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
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
    const found = page.find((element) => element.type === 'number');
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

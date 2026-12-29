import type { QueryKey } from '@tanstack/react-query';
import { createElement, type ReactElement } from 'react';
import { vi } from 'vitest';
import { elOf, norm, pressSaying, settle } from './detailsRig';
import { elementsIn, FakeElement, type FakeNode, openPage } from './fakePage';
import { hides } from './theme';

// The display mode on the fake page of fakePage.ts (Behaviour 15, Failure 29). Browser storage is faked
// at its boundary, in each of the states the spec names: holding a mode or not, refusing a write,
// unreadable, or unavailable altogether. Each mount loads the application modules afresh, as a new visit
// to the page does, so a mode read on load is read from the storage the test set up (ledger Ruling B).
// React, React Query and the components are the real ones; no server answers (a fetch is refused). The
// caller unmounts its pages, then calls restoreStorage and unstubs the globals, in its own afterEach.

/** The one storage key of the display mode (bundle). */
export const MODE_KEY = 'cachewise.displayMode';

/** A browser's Storage, every member of its shape. */
export class FakeStorage {
  readonly held = new Map<string, string>();
  readonly #refuses: boolean;
  readonly #unreadable: boolean;
  constructor(entries: Record<string, string>, refuses: boolean, unreadable: boolean) {
    for (const [key, value] of Object.entries(entries)) this.held.set(key, value);
    this.#refuses = refuses;
    this.#unreadable = unreadable;
  }
  get length(): number {
    return this.held.size;
  }
  key(index: number): string | null {
    return [...this.held.keys()][index] ?? null;
  }
  getItem(key: string): string | null {
    if (this.#unreadable) throw new DOMException('The operation is insecure.', 'SecurityError');
    return this.held.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    if (this.#refuses) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    this.held.set(key, String(value));
  }
  removeItem(key: string): void {
    if (this.#refuses) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    this.held.delete(key);
  }
  clear(): void {
    if (this.#refuses) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    this.held.clear();
  }
}

/** The states of browser storage the spec names (Behaviour 15, Failure 29, Data flow step 1). */
export type StorageSetup =
  | { kind: 'working'; mode?: string }
  | { kind: 'refusing writes'; mode?: string }
  | { kind: 'unreadable' }
  | { kind: 'unavailable' };

const ORIGINAL_STORAGE = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

function installStorage(setup: StorageSetup): FakeStorage | null {
  if (setup.kind === 'unavailable') {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get: () => {
        throw new DOMException('The operation is insecure.', 'SecurityError');
      },
    });
    return null;
  }
  const mode = setup.kind === 'unreadable' ? undefined : setup.mode;
  const store = new FakeStorage(mode === undefined ? {} : { [MODE_KEY]: mode }, setup.kind === 'refusing writes', setup.kind === 'unreadable');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: store });
  return store;
}

/** Puts the global localStorage back as it was before any mount. */
export function restoreStorage(): void {
  if (ORIGINAL_STORAGE === undefined) Reflect.deleteProperty(globalThis, 'localStorage');
  else Object.defineProperty(globalThis, 'localStorage', ORIGINAL_STORAGE);
}

/** An event stream that never connects: the server's stream is not running in these tests. */
class NoStream {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  readonly CONNECTING = 0;
  readonly OPEN = 1;
  readonly CLOSED = 2;
  readonly url: string;
  readonly withCredentials = false;
  readyState = 0;
  onopen: null = null;
  onmessage: null = null;
  onerror: null = null;
  constructor(url: string | URL) {
    this.url = String(url);
  }
  addEventListener(): void {
    return undefined;
  }
  removeEventListener(): void {
    return undefined;
  }
  dispatchEvent(): boolean {
    return true;
  }
  close(): void {
    this.readyState = 2;
  }
}

/** The window members a browser has and the fake page lacks: its events, its size, matchMedia (a mouse, no motion preference), scrolling and the event stream. */
function stubWindow(): void {
  const events = new EventTarget();
  vi.stubGlobal('innerWidth', 1280);
  vi.stubGlobal('innerHeight', 800);
  vi.stubGlobal('addEventListener', events.addEventListener.bind(events));
  vi.stubGlobal('removeEventListener', events.removeEventListener.bind(events));
  vi.stubGlobal('dispatchEvent', events.dispatchEvent.bind(events));
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: /prefers-reduced-motion\s*:\s*no-preference|hover\s*:\s*hover|pointer\s*:\s*fine/.test(media),
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => true,
  }));
  vi.stubGlobal('scrollTo', () => undefined);
  vi.stubGlobal('EventSource', NoStream);
}

function kept(node: FakeNode): boolean {
  return !(node instanceof FakeElement) || !hides(elOf(node));
}

/** Text nodes a reader sees: none inside an element hidden by an attribute or by a rule of the theme. */
function shownTextNodes(node: FakeNode): FakeNode[] {
  if (node.nodeType === 3) return [node];
  if (!kept(node)) return [];
  return node.childNodes.flatMap(shownTextNodes);
}

const escapeText = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// A browser's setAttribute turns every value into a string; React hands numeric props (tabIndex, colSpan,
// aria-valuemax, a chart's r and width) to the fake page as numbers, so the value is made a string here.
const escapeAttr = (value: string | number): string =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;');

/** The fake page's tree as markup, so the markup readers of screens.ts and theme.ts read it. */
function serialize(node: FakeNode): string {
  if (node.nodeType === 3) return escapeText(node.nodeValue ?? '');
  if (node.nodeType === 8) return '';
  const inner = node.childNodes.map(serialize).join('');
  if (!(node instanceof FakeElement)) return inner;
  const tag = node.nodeName.toLowerCase();
  const attrs = [...node.attributes].map(([name, value]) => ` ${name}="${escapeAttr(value)}"`).join('');
  return `<${tag}${attrs}>${inner}</${tag}>`;
}

function textOfIds(elements: FakeElement[], ids: string): string {
  return ids
    .split(/\s+/)
    .map((id) => elements.find((e) => e.getAttribute('id') === id)?.textContent ?? '')
    .join(' ');
}

/** The names a control is given: its text, aria-label, aria-labelledby, a label around it and a label for its id. */
export function namesOf(control: FakeElement, elements: FakeElement[]): string[] {
  const id = control.getAttribute('id');
  const around: string[] = [];
  for (let node = control.parentNode; node !== null; node = node.parentNode) {
    if (node instanceof FakeElement && node.nodeName === 'LABEL') around.push(node.textContent);
  }
  return [
    control.textContent,
    control.getAttribute('aria-label') ?? '',
    textOfIds(elements, control.getAttribute('aria-labelledby') ?? ''),
    ...around,
    ...elements.filter((e) => e.nodeName === 'LABEL' && id !== null && e.getAttribute('for') === id).map((e) => e.textContent),
  ].map(norm);
}

/** The controls named "Accessible mode" (ledger Ruling D): a button, an input or an element with role switch. */
function switchesIn(root: FakeElement): FakeElement[] {
  const elements = elementsIn(root);
  return elements.filter(
    (e) =>
      (e.nodeName === 'BUTTON' || e.nodeName === 'INPUT' || e.getAttribute('role') === 'switch') &&
      namesOf(e, elements).some((name) => name.includes('accessible mode')),
  );
}

/** A definition list: the text of each term and each definition, normalised. */
export interface DefinitionList {
  terms: string[];
  definitions: string[];
}

/** Every definition list under the element, in document order. */
export function listsIn(root: FakeElement): DefinitionList[] {
  return elementsIn(root)
    .filter((e) => e.nodeName === 'DL')
    .map((dl) => {
      const inside = elementsIn(dl);
      return {
        terms: inside.filter((e) => e.nodeName === 'DT').map((e) => norm(e.textContent)),
        definitions: inside.filter((e) => e.nodeName === 'DD').map((e) => norm(e.textContent)),
      };
    });
}

export interface ModePage {
  /** The element the tree is mounted in. */
  root: FakeElement;
  /** The mounted tree as markup. */
  markup: () => string;
  /** The text a reader sees, normalised. */
  text: () => string;
  /** The data-mode of the element with class shell, or null when there is none. */
  mode: () => string | null;
  /** What browser storage holds under the mode's key, read past the fake's refusals; null when nothing or no storage. */
  held: () => string | null;
  /** How many controls are named "Accessible mode". */
  switches: () => number;
  /** How many elements carry role alert. */
  alerts: () => number;
  /** Clicks the first control named "Accessible mode" as a person does, and lets React draw. */
  press: () => Promise<void>;
  /** Clicks the `nth` button (0 first) whose text holds the phrase, as detailsRig's Page.press does, and lets React draw. */
  pressSaying: (phrase: string, nth?: number) => Promise<void>;
  /** Unmounts the tree and lets React's queued work drain while the page is still in place. */
  unmount: () => Promise<void>;
}

/**
 * Mounts on a fresh page with browser storage in the given state and the application modules loaded
 * afresh: `build` imports what it renders (dynamic import), after the storage is in place. The clock is
 * pinned at `now`; `data` seeds queries kept fresh.
 */
export async function openMode(storage: StorageSetup, build: () => Promise<ReactElement>, now: number, data: [QueryKey, unknown][] = []): Promise<ModePage> {
  vi.resetModules();
  vi.stubGlobal('fetch', () => Promise.reject(new Error('no server answers in this test')));
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(now);
  const { page, createRoot, flushSync, QueryClient, QueryClientProvider } = await openPage();
  Object.assign(page, { getElementById: (id: string) => elementsIn(page).find((e) => e.getAttribute('id') === id) ?? null });
  stubWindow();
  const store = installStorage(storage);
  const tree = await build();

  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  for (const [key, value] of data) client.setQueryData(key, value);
  const container = page.createElement('div');
  page.body.appendChild(container);
  const handle: unknown = container;
  const root = createRoot(handle as HTMLElement);
  root.render(createElement(QueryClientProvider, { client }, tree));
  await settle();

  return {
    root: container,
    markup: () => container.childNodes.map(serialize).join(''),
    text: () => norm(shownTextNodes(container).map((node) => node.nodeValue ?? '').join(' ')),
    mode: () => elementsIn(container).find((e) => elOf(e).classes.includes('shell'))?.getAttribute('data-mode') ?? null,
    held: () => store?.held.get(MODE_KEY) ?? null,
    switches: () => switchesIn(container).length,
    alerts: () => elementsIn(container).filter((e) => e.getAttribute('role') === 'alert').length,
    press: async () => {
      const control = switchesIn(container)[0];
      if (control === undefined) throw new Error('no control is named "Accessible mode"');
      // A browser flips a checkbox before it sends the click.
      if (control.nodeName === 'INPUT') control.checked = !control.checked;
      control.focus();
      control.fire('click');
      await settle();
    },
    pressSaying: (phrase, nth = 0) => pressSaying(container, phrase, nth),
    unmount: async () => {
      flushSync(() => root.unmount());
      client.clear();
      await settle();
    },
  };
}

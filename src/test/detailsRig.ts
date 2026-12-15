import { createElement, type ReactElement } from 'react';
import { vi } from 'vitest';
import type { El } from './theme';

// Mounts a tree on a page and presses its buttons as a person does. The suite has no browser, so the
// page is faked as minutesFieldRig.ts fakes it: a tree React can write to, events that pass down and up
// it, and one focused element. Unlike that rig this page keeps the attributes React writes, so what a
// screen reader is given can be read back. React, React Query and the components are the real ones;
// no server answers (a fetch is refused).

interface FakeEvent {
  type: string;
  target: FakeNode;
  bubbles: boolean;
  timeStamp: number;
  defaultPrevented: boolean;
  preventDefault: () => void;
  stopPropagation: () => void;
}

type Listener = (event: FakeEvent) => void;

const HTML = 'http://www.w3.org/1999/xhtml';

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
  get textContent(): string {
    return this.nodeType === 3 ? (this.nodeValue ?? '') : this.childNodes.map((child) => child.textContent).join('');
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
  fire(type: string): void {
    const event: FakeEvent = {
      type,
      target: this,
      bubbles: true,
      timeStamp: Date.now(),
      defaultPrevented: false,
      preventDefault: () => {
        event.defaultPrevented = true;
      },
      stopPropagation: () => undefined,
    };
    const path: FakeNode[] = [];
    for (let node: FakeNode | null = this; node; node = node.parentNode) path.push(node);
    for (const [nodes, capture] of [[path.toReversed(), true], [path, false]] as const) {
      const called = nodes.flatMap((node) => node.listeners).filter((l) => l.type === type && l.capture === capture);
      for (const { listener } of called) listener(event);
    }
  }
}

class FakeElement extends FakeNode {
  readonly attributes = new Map<string, string>();
  readonly style: Record<string, unknown> = { setProperty: () => undefined, removeProperty: () => undefined };
  type = '';
  constructor(
    nodeName: string,
    ownerDocument: FakeDocument | null,
    readonly namespaceURI: string,
  ) {
    super(1, nodeName, ownerDocument);
  }
  get tagName(): string {
    return this.nodeName;
  }
  setAttribute(name: string, value: string): void {
    this.attributes.set(name.toLowerCase(), value);
  }
  setAttributeNS(_namespace: string | null, name: string, value: string): void {
    this.setAttribute(name, value);
  }
  removeAttribute(name: string): void {
    this.attributes.delete(name.toLowerCase());
  }
  removeAttributeNS(_namespace: string | null, name: string): void {
    this.removeAttribute(name);
  }
  getAttribute(name: string): string | null {
    return this.attributes.get(name.toLowerCase()) ?? null;
  }
  hasAttribute(name: string): boolean {
    return this.attributes.has(name.toLowerCase());
  }
  focus(): void {
    if (this.ownerDocument) this.ownerDocument.activeElement = this;
  }
  blur(): void {
    if (this.ownerDocument) this.ownerDocument.activeElement = this.ownerDocument.body;
  }
}

class FakeDocument extends FakeNode {
  readonly oninput = null;
  readonly defaultView = globalThis;
  readonly documentElement: FakeElement;
  readonly head: FakeElement;
  readonly body: FakeElement;
  activeElement: FakeNode;
  constructor() {
    super(9, '#document', null);
    this.documentElement = this.createElement('html');
    this.head = this.createElement('head');
    this.body = this.createElement('body');
    this.appendChild(this.documentElement);
    this.documentElement.appendChild(this.head);
    this.documentElement.appendChild(this.body);
    this.activeElement = this.body;
  }
  createElement(tag: string): FakeElement {
    return new FakeElement(tag.toUpperCase(), this, HTML);
  }
  createElementNS(namespace: string, tag: string): FakeElement {
    return new FakeElement(tag, this, namespace);
  }
  createTextNode(text: string): FakeNode {
    const node = new FakeNode(3, '#text', this);
    node.nodeValue = text;
    return node;
  }
  createComment(text: string): FakeNode {
    const node = new FakeNode(8, '#comment', this);
    node.nodeValue = text;
    return node;
  }
}

/** Lower case, whitespace collapsed. */
export function norm(text: string): string {
  return text.replace(/\s+/g, ' ').trim().toLowerCase();
}

function hiddenElement(node: FakeNode): boolean {
  return node instanceof FakeElement && (node.hasAttribute('hidden') || node.getAttribute('aria-hidden') === 'true');
}

/** Text nodes a screen reader reaches: none inside a hidden or aria-hidden element. */
function shownTextNodes(node: FakeNode): FakeNode[] {
  if (node.nodeType === 3) return [node];
  if (hiddenElement(node)) return [];
  return node.childNodes.flatMap(shownTextNodes);
}

function elementsIn(node: FakeNode): FakeElement[] {
  const own = node instanceof FakeElement ? [node] : [];
  return [...own, ...node.childNodes.flatMap(elementsIn)];
}

function elOf(element: FakeElement): El {
  return {
    tag: element.nodeName.toLowerCase(),
    classes: (element.getAttribute('class') ?? '').split(/\s+/).filter((c) => c !== ''),
    attrs: [...element.attributes.keys()],
  };
}

export interface Page {
  /** The text a screen reader reads from the page: text nodes outside hidden elements, joined by spaces, normalised. */
  text: () => string;
  /** Every title attribute on the page, in document order, with the role of the element carrying it. */
  titles: () => { title: string; role: string | null }[];
  /** The elements around the first shown text node whose text holds `token`, innermost first; empty when none does. */
  around: (token: string) => El[];
  /** Clicks the `nth` button (0 first) whose text holds the phrase, as Enter on a focused button does, and lets React draw. */
  press: (phrase: string, nth?: number) => Promise<void>;
  /** Unmounts the tree and lets React's queued work (passive effect cleanups) drain while the page is still in place. */
  unmount: () => Promise<void>;
}

async function settle(): Promise<void> {
  for (let i = 0; i < 3; i++) await new Promise((resolve) => setImmediate(resolve));
}

/** Mounts the tree on a fresh page, the clock pinned at `now`. */
export async function mount(tree: ReactElement, now: number): Promise<Page> {
  const page = new FakeDocument();
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('document', page);
  vi.stubGlobal('HTMLIFrameElement', class {});
  vi.stubGlobal('getSelection', () => ({ anchorNode: null, anchorOffset: 0, focusNode: null, focusOffset: 0 }));
  vi.stubGlobal('fetch', () => Promise.reject(new Error('no server answers in this test')));
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(now);

  // React looks for a page once, when it loads, so it loads after the page is in place.
  const { createRoot } = await import('react-dom/client');
  const { flushSync } = await import('react-dom');
  const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');

  const client = new QueryClient();
  const container = page.createElement('div');
  page.body.appendChild(container);
  const handle: unknown = container;
  const root = createRoot(handle as HTMLElement);
  root.render(createElement(QueryClientProvider, { client }, tree));
  await settle();

  return {
    text: () => norm(shownTextNodes(container).map((node) => node.nodeValue ?? '').join(' ')),
    titles: () =>
      elementsIn(container)
        .filter((element) => element.hasAttribute('title'))
        .map((element) => ({ title: element.getAttribute('title') ?? '', role: element.getAttribute('role') })),
    around: (token) => {
      const hit = shownTextNodes(container).find((node) => norm(node.nodeValue ?? '').includes(norm(token)));
      const path: El[] = [];
      for (let node = hit?.parentNode ?? null; node !== null && node !== container; node = node.parentNode) {
        if (node instanceof FakeElement) path.push(elOf(node));
      }
      return path;
    },
    press: async (phrase, nth = 0) => {
      const buttons = elementsIn(container).filter((element) => element.nodeName === 'BUTTON' && norm(element.textContent).includes(norm(phrase)));
      const button = buttons[nth];
      if (button === undefined) throw new Error(`no button number ${nth + 1} says "${phrase}"`);
      button.focus();
      button.fire('click');
      await settle();
    },
    unmount: async () => {
      // React flushes passive effects after unmount on a later tick; the stubbed window and page must
      // still be there when it does, so the caller unstubs the globals only once this settles.
      flushSync(() => root.unmount());
      client.clear();
      await settle();
    },
  };
}

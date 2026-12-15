import type { QueryClient as Client, QueryClientProvider as Provider } from '@tanstack/react-query';
import type { flushSync as flush } from 'react-dom';
import type { createRoot as rootOf } from 'react-dom/client';
import { vi } from 'vitest';

// The page the press rigs mount on. The suite has no browser, so the page is faked: a tree React can
// write to, events that pass down and up it, and one focused element. It keeps the attributes React
// writes, and a field keeps what is typed into it. Two rules of a browser hold: a key goes to the
// focused element only, and an element taken off the page loses the focus.

export interface FakeEvent {
  type: string;
  target: FakeNode;
  key?: string;
  bubbles: boolean;
  /** Fixed; React reads a falsy time stamp as now, by the clock the rig has pinned. */
  timeStamp: number;
  defaultPrevented: boolean;
  preventDefault: () => void;
  stopPropagation: () => void;
}

type Listener = (event: FakeEvent) => void;

const HTML = 'http://www.w3.org/1999/xhtml';

export class FakeNode {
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
  /** Sends the event down the path to this node and back up, capture listeners first. */
  fire(type: string, key?: string): void {
    const event: FakeEvent = {
      type,
      target: this,
      key,
      bubbles: true,
      timeStamp: 0,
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

export class FakeElement extends FakeNode {
  readonly attributes = new Map<string, string>();
  readonly style: Record<string, unknown> = { setProperty: () => undefined, removeProperty: () => undefined };
  type = '';
  name = '';
  checked = false;
  selected = false;
  defaultValue = '';
  #typed = '';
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
  /** What the person's key does to the field's text, with the event a browser sends for it. */
  edit(next: (text: string) => string): void {
    this.#typed = next(this.#typed);
    this.fire('input');
  }
}

export class FakeDocument extends FakeNode {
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

/** Every element at or under the node, in document order. */
export function elementsIn(node: FakeNode): FakeElement[] {
  const own = node instanceof FakeElement ? [node] : [];
  return [...own, ...node.childNodes.flatMap(elementsIn)];
}

export interface OpenPage {
  page: FakeDocument;
  createRoot: typeof rootOf;
  flushSync: typeof flush;
  QueryClient: typeof Client;
  QueryClientProvider: typeof Provider;
}

/**
 * A fresh page, made the global window and document, with React and React Query loaded once it is in
 * place: React looks for a page once, when it loads. A rig fakes its clock and its server first.
 */
export async function openPage(): Promise<OpenPage> {
  const page = new FakeDocument();
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('document', page);
  vi.stubGlobal('HTMLIFrameElement', class {});
  vi.stubGlobal('getSelection', () => ({ anchorNode: null, anchorOffset: 0, focusNode: null, focusOffset: 0 }));
  const { createRoot } = await import('react-dom/client');
  const { flushSync } = await import('react-dom');
  const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
  return { page, createRoot, flushSync, QueryClient, QueryClientProvider };
}

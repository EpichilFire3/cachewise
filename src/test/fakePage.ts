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
  /** A popover's toggle events carry the state it leaves and the state it enters. */
  oldState?: 'open' | 'closed';
  newState?: 'open' | 'closed';
  /** What made a pointer event or a click, set by tapOn alone. */
  pointerType?: 'touch';
}

/** What an event carries besides its type and key: whether it bubbles (true unless said), a toggle's states, and a finger as its pointer. */
export interface FireOptions {
  bubbles?: boolean;
  oldState?: 'open' | 'closed';
  newState?: 'open' | 'closed';
  pointerType?: 'touch';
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
  /** Sends the event down the path to this node and back up, capture listeners first; an event that does not bubble goes back up no further than this node. */
  fire(type: string, key?: string, options: FireOptions = {}): FakeEvent {
    const { bubbles = true, oldState, newState, pointerType } = options;
    const event: FakeEvent = {
      type,
      target: this,
      key,
      bubbles,
      timeStamp: 0,
      defaultPrevented: false,
      preventDefault: () => {
        event.defaultPrevented = true;
      },
      stopPropagation: () => undefined,
      ...(oldState === undefined ? {} : { oldState }),
      ...(newState === undefined ? {} : { newState }),
      ...(pointerType === undefined ? {} : { pointerType }),
    };
    const path: FakeNode[] = [];
    for (let node: FakeNode | null = this; node; node = node.parentNode) path.push(node);
    const upward: FakeNode[] = bubbles ? path : [this];
    for (const [nodes, capture] of [[path.toReversed(), true], [upward, false]] as const) {
      const called = nodes.flatMap((node) => node.listeners).filter((l) => l.type === type && l.capture === capture);
      for (const { listener } of called) listener(event);
    }
    return event;
  }
}

/** A class (`.panel`), or an attribute present (`[data-tip]`) or holding a value (`[data-tip="k"]`). */
const CLASS_OR_ATTRIBUTE = /\.([\w-]+)|\[\s*([\w-]+)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([\w-]+))\s*)?\]/g;

/**
 * Whether an element is one the selector names. The fake page knows a tag name, classes and attributes, alone or
 * joined (`section.panel[id]`), and a comma-separated list of those; it throws on any other selector.
 */
function selectorTest(selector: string): (element: FakeElement) => boolean {
  const tests = selector.split(',').map((listed) => {
    const part = listed.trim();
    const tag = /^[a-z][a-z0-9-]*/i.exec(part)?.[0] ?? '';
    const rest = part.slice(tag.length);
    if (part === '' || rest.replace(CLASS_OR_ATTRIBUTE, '') !== '') throw new Error(`the fake page does not know the selector ${selector}`);
    const conditions = [...rest.matchAll(CLASS_OR_ATTRIBUTE)].map((found) => {
      const className = found[1];
      if (className !== undefined) return (element: FakeElement): boolean => (element.getAttribute('class') ?? '').split(/\s+/).includes(className);
      const name = found[2] ?? '';
      const value = found[3] ?? found[4] ?? found[5];
      return (element: FakeElement): boolean => (value === undefined ? element.hasAttribute(name) : element.getAttribute(name) === value);
    });
    return (element: FakeElement): boolean => (tag === '' || element.nodeName.toLowerCase() === tag.toLowerCase()) && conditions.every((holds) => holds(element));
  });
  return (element) => tests.some((test) => test(element));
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
  /** A browser brings the element that takes the focus into view, unless the caller asks it not to. */
  focus(options?: { preventScroll?: boolean }): void {
    if (this.ownerDocument === null) return;
    this.ownerDocument.activeElement = this;
    if (options?.preventScroll !== true) this.ownerDocument.inView = this;
  }
  scrollIntoView(): void {
    if (this.ownerDocument) this.ownerDocument.inView = this;
  }
  blur(): void {
    if (this.ownerDocument) this.ownerDocument.activeElement = this.ownerDocument.body;
  }
  /** The page has no layout, so every element reports one box of the same size, well inside the window displayModeRig.ts gives the page. */
  getBoundingClientRect(): { x: number; y: number; left: number; top: number; right: number; bottom: number; width: number; height: number; toJSON: () => object } {
    const box = { x: 100, y: 100, left: 100, top: 100, right: 140, bottom: 120, width: 40, height: 20 };
    return { ...box, toJSON: () => box };
  }
  // The browser's popover feature: an element with the popover attribute is hidden until shown, and
  // `:popover-open` matches it while it is shown. Showing or hiding sends beforetoggle (which can stop a
  // show) and toggle, neither bubbling. One popover's showing does not close another here.
  showPopover(): void {
    this.#setPopover(true);
  }
  hidePopover(): void {
    this.#setPopover(false);
  }
  togglePopover(options?: boolean | { force?: boolean }): boolean {
    const force = typeof options === 'boolean' ? options : options?.force;
    this.#setPopover(force ?? !this.#popoverOpen());
    return this.#popoverOpen();
  }
  /**
   * Whether the selector matches this element: a state the person acts below set (shown, hovered, focused, focused by
   * keyboard), or a form selectorTest knows.
   */
  matches(selector: string): boolean {
    const page = this.ownerDocument;
    switch (selector.trim()) {
      case ':popover-open':
        return this.#popoverOpen();
      case ':hover':
        return page?.hovered != null && this.contains(page.hovered);
      case ':focus':
        return page?.activeElement === this;
      case ':focus-visible':
        return page?.activeElement === this && page.focusVisible;
      default:
        return selectorTest(selector)(this);
    }
  }
  /** The nearest element the selector matches, from this one up through its ancestors; null: none does. */
  closest(selector: string): FakeElement | null {
    for (let at: FakeNode | null = this; at !== null; at = at.parentNode) {
      if (at instanceof FakeElement && at.matches(selector)) return at;
    }
    return null;
  }
  /** The elements under this one the selector matches, in document order, in the forms selectorTest knows. */
  querySelectorAll(selector: string): FakeElement[] {
    return elementsIn(this).slice(1).filter(selectorTest(selector));
  }
  #popoverOpen(): boolean {
    return this.ownerDocument?.openPopovers.includes(this) ?? false;
  }
  #setPopover(open: boolean): void {
    const page = this.ownerDocument;
    if (!this.hasAttribute('popover')) throw new DOMException('The element has no popover attribute.', 'NotSupportedError');
    if (page === null) throw new DOMException('The element is not on a page.', 'InvalidStateError');
    if (this.#popoverOpen() === open) return;
    const states: FireOptions = open ? { bubbles: false, oldState: 'closed', newState: 'open' } : { bubbles: false, oldState: 'open', newState: 'closed' };
    const before = this.fire('beforetoggle', undefined, states);
    if (open && before.defaultPrevented) return;
    if (open) page.openPopovers.push(this);
    else page.openPopovers.splice(page.openPopovers.indexOf(this), 1);
    this.fire('toggle', undefined, states);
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
  /** What was last brought into view, by the focus or by scrollIntoView; the page has no layout, so nothing else moves the view. */
  inView: FakeElement | null = null;
  /** The popovers shown, the last shown last. */
  readonly openPopovers: FakeElement[] = [];
  /** The element the mouse is over, by pointerOnto and pointerOff. */
  hovered: FakeElement | null = null;
  /** Whether the focus last arrived by keyboard (focusOnto) rather than by a click. */
  focusVisible = false;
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

// A person's acts, as a browser turns them into events. A bubbling event goes on past the page to the
// window when a rig has given the window events (displayModeRig.ts does), its target the page's node. What
// a browser does by default follows the events: a popover's light dismiss after pointerup, the toggle of
// an invoker's (popovertarget) popover after an uncancelled click, and the close of the last shown popover
// that light dismiss closes after an uncancelled Escape.

interface WindowEvents {
  dispatchEvent?: (event: Event) => boolean;
}

/** Fires the event on the node, then on the window if it bubbles; a cancel on either is the event's. */
function dispatch(node: FakeNode, type: string, key?: string, options: FireOptions = {}): FakeEvent {
  const event = node.fire(type, key, options);
  const win = globalThis as unknown as WindowEvents;
  if (event.bubbles && typeof win.dispatchEvent === 'function') {
    const outer = new Event(type, { cancelable: true });
    Object.defineProperties(outer, { target: { value: node }, key: { value: key }, pointerType: { value: options.pointerType } });
    win.dispatchEvent(outer);
    if (outer.defaultPrevented) event.preventDefault();
  }
  return event;
}

/** How a popover closes: auto (the attribute empty or "auto") and hint by light dismiss and Escape, manual only when hidden. */
function popoverKind(element: FakeElement): 'auto' | 'hint' | 'manual' {
  const value = (element.getAttribute('popover') ?? '').trim().toLowerCase();
  if (value === '' || value === 'auto') return 'auto';
  return value === 'hint' ? 'hint' : 'manual';
}

/** The elements naming the popover in popovertarget: its invokers. */
function invokersOf(popover: FakeElement): FakeElement[] {
  const id = popover.getAttribute('id');
  const page = popover.ownerDocument;
  return id === null || page === null ? [] : elementsIn(page).filter((e) => e.getAttribute('popovertarget') === id);
}

/** Hides every shown auto or hint popover that neither holds the node nor has an invoker holding it. */
function lightDismiss(node: FakeNode): void {
  for (const popover of [...(node.ownerDocument?.openPopovers ?? [])].reverse()) {
    if (popoverKind(popover) === 'manual' || popover.contains(node) || invokersOf(popover).some((invoker) => invoker.contains(node))) continue;
    popover.hidePopover();
  }
}

/** A click's default on an invoker: the nearest button holding the node toggles, shows or hides the popover its popovertarget names. */
function invoke(node: FakeNode): void {
  let button: FakeNode | null = node;
  while (button !== null && !(button instanceof FakeElement && button.nodeName === 'BUTTON')) button = button.parentNode;
  if (!(button instanceof FakeElement) || button.hasAttribute('disabled')) return;
  const id = button.getAttribute('popovertarget');
  const page = button.ownerDocument;
  const popover = id === null || page === null ? undefined : elementsIn(page).find((e) => e.getAttribute('id') === id && e.hasAttribute('popover'));
  if (popover === undefined) return;
  const action = (button.getAttribute('popovertargetaction') ?? 'toggle').toLowerCase();
  if (action === 'show') popover.showPopover();
  else if (action === 'hide') popover.hidePopover();
  else popover.togglePopover();
}

const FOCUSABLE = new Set(['BUTTON', 'INPUT', 'SELECT', 'TEXTAREA']);

/** The element a click focuses: the nearest one holding the node that takes focus, or none. */
function focusableAround(node: FakeNode): FakeElement | null {
  for (let at: FakeNode | null = node; at !== null; at = at.parentNode) {
    if (!(at instanceof FakeElement)) continue;
    if (FOCUSABLE.has(at.nodeName) || (at.nodeName === 'A' && at.hasAttribute('href')) || at.hasAttribute('tabindex')) return at;
  }
  return null;
}

/** Moves the focus on the page to the element, or off any element when null: blur and focusout on the one losing it, focus and focusin on the one gaining it. */
function moveFocus(page: FakeDocument | null, to: FakeElement | null, byKeyboard: boolean): void {
  if (page === null) return;
  const was = page.activeElement;
  if (was === to) return;
  page.focusVisible = byKeyboard;
  if (was instanceof FakeElement && was !== page.body) {
    was.blur();
    was.fire('blur', undefined, { bubbles: false });
    dispatch(was, 'focusout');
  }
  if (to === null) return;
  to.focus();
  to.fire('focus', undefined, { bubbles: false });
  dispatch(to, 'focusin');
}

/** A mouse moving onto the element: pointerover and mouseover, each with its enter event, which does not bubble. */
export function pointerOnto(element: FakeElement): void {
  if (element.ownerDocument) element.ownerDocument.hovered = element;
  dispatch(element, 'pointerover');
  element.fire('pointerenter', undefined, { bubbles: false });
  dispatch(element, 'mouseover');
  element.fire('mouseenter', undefined, { bubbles: false });
}

/** A mouse moving off the element onto nothing that has a listener. */
export function pointerOff(element: FakeElement): void {
  if (element.ownerDocument?.hovered === element) element.ownerDocument.hovered = null;
  dispatch(element, 'pointerout');
  element.fire('pointerleave', undefined, { bubbles: false });
  dispatch(element, 'mouseout');
  element.fire('mouseleave', undefined, { bubbles: false });
}

/** The keyboard's focus arriving on the element, as Tab brings it. */
export function focusOnto(element: FakeElement): void {
  moveFocus(element.ownerDocument, element, true);
}

/**
 * A mouse click on the element. With `focuses`, the press moves the focus to what it lands on, as
 * Chromium and Firefox do; without, the focus stays where it is, as Safari leaves it on a clicked button.
 */
export function clickOn(element: FakeElement, focuses = true): void {
  dispatch(element, 'pointerdown');
  dispatch(element, 'mousedown');
  if (focuses) moveFocus(element.ownerDocument, focusableAround(element), false);
  dispatch(element, 'pointerup');
  lightDismiss(element);
  dispatch(element, 'mouseup');
  const click = dispatch(element, 'click');
  if (!click.defaultPrevented) invoke(element);
}

/**
 * A finger's tap on the element, in a browser's order: the touch pointer arrives, presses, lifts and is gone, then the
 * mouse events a browser makes up for a tap, and the click. The made-up mouse stays on the element until the next tap.
 */
export function tapOn(element: FakeElement): void {
  const page = element.ownerDocument;
  const touch: FireOptions = { pointerType: 'touch' };
  dispatch(element, 'pointerover', undefined, touch);
  element.fire('pointerenter', undefined, { ...touch, bubbles: false });
  dispatch(element, 'pointerdown', undefined, touch);
  dispatch(element, 'pointerup', undefined, touch);
  lightDismiss(element);
  dispatch(element, 'pointerout', undefined, touch);
  element.fire('pointerleave', undefined, { ...touch, bubbles: false });
  const was = page?.hovered ?? null;
  if (was !== null && was !== element) {
    dispatch(was, 'mouseout');
    was.fire('mouseleave', undefined, { bubbles: false });
  }
  if (page) page.hovered = element;
  dispatch(element, 'mouseover');
  element.fire('mouseenter', undefined, { bubbles: false });
  dispatch(element, 'mousedown');
  moveFocus(page, focusableAround(element), false);
  dispatch(element, 'mouseup');
  const click = dispatch(element, 'click', undefined, touch);
  if (!click.defaultPrevented) invoke(element);
}

/** A key pressed and let go where the focus is. */
export function pressKey(page: FakeDocument, key: string): void {
  const at = page.activeElement;
  const down = dispatch(at, 'keydown', key);
  if (key === 'Escape' && !down.defaultPrevented) {
    const last = [...page.openPopovers].reverse().find((popover) => popoverKind(popover) !== 'manual');
    last?.hidePopover();
  }
  dispatch(at, 'keyup', key);
}

export interface OpenPage {
  page: FakeDocument;
  createRoot: typeof rootOf;
  flushSync: typeof flush;
  QueryClient: typeof Client;
  QueryClientProvider: typeof Provider;
}

/** What React Query has put off telling its readers, oldest first. */
const notices = new Set<() => void>();

/** React Query's own way of putting a notice off, a timeout of 0, with a list of those still waiting. */
function putOff(notice: () => void): void {
  notices.add(notice);
  setTimeout(() => {
    if (notices.delete(notice)) notice();
  }, 0);
}

/** Delivers now every notice still waiting, so none reaches React once the page is gone; whether there was any. */
export function deliverNotices(): boolean {
  const waiting = [...notices];
  notices.clear();
  for (const notice of waiting) notice();
  return waiting.length > 0;
}

/** Gives the window matchMedia, as a wide window with a mouse and no motion preference answers: no max-width query holds. A rig calls it once its page is open. */
export function stubMatchMedia(): void {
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
}

/**
 * A fresh page, made the global window and document, with React and React Query loaded once it is in
 * place: React looks for a page once, when it loads. A rig fakes its clock and its server first, and takes its
 * tree off the page with detailsRig.ts's closeTree before the globals are unstubbed.
 */
export async function openPage(): Promise<OpenPage> {
  const page = new FakeDocument();
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('document', page);
  vi.stubGlobal('HTMLIFrameElement', class {});
  vi.stubGlobal('getSelection', () => ({ anchorNode: null, anchorOffset: 0, focusNode: null, focusOffset: 0 }));
  const { createRoot } = await import('react-dom/client');
  const { flushSync } = await import('react-dom');
  const { notifyManager, QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
  notifyManager.setScheduler(putOff);
  return { page, createRoot, flushSync, QueryClient, QueryClientProvider };
}

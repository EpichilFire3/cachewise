import type { QueryKey } from '@tanstack/react-query';
import { createElement } from 'react';
import { vi } from 'vitest';
import { fakeClockAndFrames } from './conceptRig';
import { settle } from './detailsRig';
import { FakeStorage, type ModePage, openMode } from './displayModeRig';
import { clickOn, elementsIn, FakeDocument, FakeElement, type FakeEvent, type FakeNode } from './fakePage';
import { weekOfHome } from './homeRig';
import { liveResponse, NOW } from './shellFixtures';
import { screenData } from './shellScreens';

// The whole App in a browser tab with a scroll position and a history (spec ui-declutter-and-cache-actions Addendum 1,
// Behaviour 81 to 83). The fake page has neither, nor a layout, so all three are faked here at the browser's boundary:
// - Every element of the main content is a row of ROW px, in document order, and the page scrolls until its last row is
//   at the top. The rail stands beside the content and does not scroll down with it; its links stand in one row of
//   RAIL_LINK px each, which scrolls sideways.
// - A followed link or a typed address adds an entry; popstate and then hashchange are sent, as Chromium does. Back and
//   Forward restore the entry's scroll between the two unless the page has set scrollRestoration to manual, and only as
//   far down as the page then drawn reaches.
// - An element that takes the focus is brought to the middle of the window when it is outside it.
// The caller closes its tabs, then calls restoreStorage and removeTempDirs, unstubs the globals and restores real timers.

const ORIGIN = 'http://127.0.0.1:4179/';
const HEIGHT = 400;
const ROW = 20;
const RAIL_LINK = 100;

interface Entry {
  hash: string;
  state: unknown;
  scrollY: number;
}

type Box = ReturnType<FakeElement['getBoundingClientRect']>;

function boxAt(left: number, top: number, width: number, height: number): Box {
  const box = { x: left, y: top, left, top, right: left + width, bottom: top + height, width, height };
  return { ...box, toJSON: () => box };
}

/** Whether a media query holds in a window this wide, with a mouse and no motion preference. */
function holds(media: string, width: number): boolean {
  const px = (length: string | undefined, unit: string | undefined): number => Number(length) * (unit === 'px' ? 1 : 16);
  const all = (pattern: RegExp, test: (bound: number) => boolean): boolean => [...media.matchAll(pattern)].every((m) => test(px(m[1], m[2])));
  return (
    all(/min-width\s*:\s*([\d.]+)(px|rem|em)/g, (bound) => width >= bound) &&
    all(/max-width\s*:\s*([\d.]+)(px|rem|em)/g, (bound) => width <= bound) &&
    all(/width\s*<=\s*([\d.]+)(px|rem|em)/g, (bound) => width <= bound) &&
    all(/width\s*<\s*([\d.]+)(px|rem|em)/g, (bound) => width < bound) &&
    all(/width\s*>=\s*([\d.]+)(px|rem|em)/g, (bound) => width >= bound) &&
    all(/width\s*>\s*([\d.]+)(px|rem|em)/g, (bound) => width > bound) &&
    (!/prefers-|hover|pointer/.test(media) || /prefers-reduced-motion\s*:\s*no-preference|hover\s*:\s*hover|pointer\s*:\s*fine/.test(media))
  );
}

function send(type: string, fields: object = {}): void {
  globalThis.dispatchEvent(Object.assign(new Event(type), fields));
}

class FakeWindow {
  scrollY = 0;
  railX = 0;
  restoration = 'auto';
  readonly #page: FakeDocument;
  readonly #width: number;
  readonly #entries: Entry[];
  #at = 0;
  constructor(page: FakeDocument, width: number, hash: string) {
    this.#page = page;
    this.#width = width;
    this.#entries = [{ hash, state: null, scrollY: 0 }];
  }

  // Layout.

  #main(): FakeElement | undefined {
    return elementsIn(this.#page).find((e) => e.nodeName === 'MAIN');
  }
  /** How far down the content the element starts; null: it is not in the main content. */
  #offsetOf(element: FakeElement): number | null {
    const main = this.#main();
    return main?.contains(element) ? elementsIn(main).indexOf(element) * ROW : null;
  }
  railLinks(): FakeElement[] {
    const main = this.#main();
    return elementsIn(this.#page).filter((e) => e.nodeName === 'A' && (e.getAttribute('href') ?? '').startsWith('#/') && !main?.contains(e));
  }
  /** Where the rail link holding the element starts in the rail's row; null: none holds it. */
  railOffsetOf(element: FakeElement): number | null {
    const at = this.railLinks().findIndex((link) => link.contains(element));
    return at < 0 ? null : at * RAIL_LINK;
  }
  boxOf(element: FakeElement): Box {
    const offset = this.#offsetOf(element);
    if (offset !== null) return boxAt(0, offset - this.scrollY, this.#width, ROW);
    const across = this.railOffsetOf(element);
    return across === null ? boxAt(0, 0, this.#width, ROW) : boxAt(across - this.railX, 0, RAIL_LINK, ROW);
  }

  // Scrolling.

  scrollToY(y: number): void {
    const main = this.#main();
    const next = Math.min(Math.max(0, y), main === undefined ? 0 : (elementsIn(main).length - 1) * ROW);
    if (next === this.scrollY) return;
    this.scrollY = next;
    queueMicrotask(() => {
      this.#page.fire('scroll');
      send('scroll');
    });
  }
  scrollRail(x: number): void {
    this.railX = Math.min(Math.max(0, x), Math.max(0, this.railLinks().length * RAIL_LINK - this.#width));
  }
  readonly scrollTo = (x?: number | ScrollToOptions, y?: number): void => {
    const top = typeof x === 'object' ? x.top : y;
    if (top !== undefined) this.scrollToY(top);
  };
  readonly scrollBy = (x?: number | ScrollToOptions, y?: number): void => {
    this.scrollToY(this.scrollY + ((typeof x === 'object' ? x.top : y) ?? 0));
  };
  /** scrollIntoView: down the page to the start unless asked otherwise, across the rail no further than needed. */
  bring(element: FakeElement, asked: unknown): void {
    const options: ScrollIntoViewOptions = typeof asked === 'object' && asked !== null ? asked : { block: asked === false ? 'end' : 'start' };
    const offset = this.#offsetOf(element);
    if (offset !== null) this.scrollToY(this.#aligned(options.block ?? 'start', offset, ROW, this.scrollY, HEIGHT));
    const across = this.railOffsetOf(element);
    if (across !== null) this.scrollRail(this.#aligned(options.inline ?? 'nearest', across, RAIL_LINK, this.railX, this.#width));
  }
  #aligned(to: ScrollLogicalPosition, start: number, size: number, from: number, room: number): number {
    if (to === 'start') return start;
    if (to === 'end') return start + size - room;
    if (to === 'center') return start - (room - size) / 2;
    return Math.max(Math.min(from, start), start + size - room);
  }
  showFocused(element: FakeElement): void {
    const offset = this.#offsetOf(element);
    if (offset !== null && (offset < this.scrollY || offset + ROW > this.scrollY + HEIGHT)) this.scrollToY(offset - HEIGHT / 2);
  }

  // The address and the history.

  #entry(): Entry {
    const entry = this.#entries[this.#at];
    if (entry === undefined) throw new Error('the history has no entry here');
    return entry;
  }
  get hash(): string {
    return this.#entry().hash;
  }
  get state(): unknown {
    return this.#entry().state;
  }
  get length(): number {
    return this.#entries.length;
  }
  #hashOf(url: string): string {
    return new URL(url, `${ORIGIN}${this.hash}`).hash;
  }
  #put(entry: Entry, isNew: boolean): void {
    this.#entry().scrollY = this.scrollY;
    if (isNew) this.#entries.splice(++this.#at, Infinity, entry);
    else this.#entries[this.#at] = entry;
  }
  /** A link, a typed address or an assignment to the location. */
  navigate(url: string, isNew = true): void {
    const was = this.hash;
    const hash = this.#hashOf(url);
    if (hash === was) return;
    this.#put({ hash, state: null, scrollY: this.scrollY }, isNew);
    queueMicrotask(() => this.#tell(was, null));
  }
  /** pushState and replaceState, of which the window is not told. */
  write(state: unknown, url: string | URL | null | undefined, isNew: boolean): void {
    this.#put({ hash: url === undefined || url === null ? this.hash : this.#hashOf(String(url)), state, scrollY: this.scrollY }, isNew);
  }
  traverse(by: number): void {
    const to = this.#entries[this.#at + by];
    if (to === undefined) return;
    const was = this.hash;
    this.#entry().scrollY = this.scrollY;
    this.#at += by;
    queueMicrotask(() => this.#tell(was, to));
  }
  #tell(was: string, back: Entry | null): void {
    send('popstate', { state: this.state });
    if (back !== null && this.restoration === 'auto') this.scrollToY(back.scrollY);
    if (this.hash !== was) send('hashchange', { oldURL: `${ORIGIN}${was}`, newURL: `${ORIGIN}${this.hash}` });
  }
}

const ELEMENT_MEMBERS = ['offsetLeft', 'offsetWidth', 'clientWidth', 'scrollWidth', 'scrollLeft', 'scrollTo'];
const WINDOW_MEMBERS = ['scrollX', 'scrollY', 'pageXOffset', 'pageYOffset'];

/** Puts the window's members in place; returns what takes them away again. */
function install(win: FakeWindow, page: FakeDocument, width: number): () => void {
  vi.stubGlobal('innerWidth', width);
  vi.stubGlobal('innerHeight', HEIGHT);
  vi.stubGlobal('sessionStorage', new FakeStorage({}, false, false));
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: holds(media, width),
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => true,
  }));
  for (const name of ['scrollTo', 'scroll']) vi.stubGlobal(name, win.scrollTo);
  vi.stubGlobal('scrollBy', win.scrollBy);
  for (const name of WINDOW_MEMBERS) Object.defineProperty(globalThis, name, { configurable: true, get: () => (name === 'scrollY' || name === 'pageYOffset' ? win.scrollY : 0) });

  vi.stubGlobal('location', {
    origin: ORIGIN.slice(0, -1),
    pathname: '/',
    search: '',
    get hash() {
      return win.hash;
    },
    set hash(value: string) {
      win.navigate(`#${value.replace(/^#/, '')}`);
    },
    get href() {
      return `${ORIGIN}${win.hash}`;
    },
    set href(value: string) {
      win.navigate(value);
    },
    assign: (url: string | URL) => win.navigate(String(url)),
    replace: (url: string | URL) => win.navigate(String(url), false),
  });
  vi.stubGlobal('history', {
    get length() {
      return win.length;
    },
    get state() {
      return win.state;
    },
    get scrollRestoration() {
      return win.restoration;
    },
    set scrollRestoration(value: string) {
      win.restoration = value;
    },
    pushState: (state: unknown, _title: string, url?: string | URL | null) => win.write(state, url, true),
    replaceState: (state: unknown, _title: string, url?: string | URL | null) => win.write(state, url, false),
    back: () => win.traverse(-1),
    forward: () => win.traverse(1),
    go: (by: number) => win.traverse(by),
  });

  // The fake page keeps what took the focus, or was brought into view, in inView; the second is taken over below.
  const seen: { last: FakeElement | null } = { last: null };
  Object.defineProperty(page, 'inView', {
    configurable: true,
    get: () => seen.last,
    set: (element: FakeElement | null) => {
      seen.last = element;
      if (element !== null) win.showFocused(element);
    },
  });
  Object.defineProperty(page.documentElement, 'scrollTop', { configurable: true, get: () => win.scrollY, set: (y: number) => win.scrollToY(y) });

  const intoView = vi.spyOn(FakeElement.prototype, 'scrollIntoView').mockImplementation(function (this: FakeElement, options?: unknown) {
    win.bring(this, options);
  });
  const box = vi.spyOn(FakeElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: FakeElement) {
    return win.boxOf(this);
  });
  const member = (name: string, descriptor: PropertyDescriptor): boolean => Reflect.defineProperty(FakeElement.prototype, name, { configurable: true, ...descriptor });
  member('offsetLeft', {
    get(this: FakeElement) {
      return win.railOffsetOf(this) ?? 0;
    },
  });
  for (const name of ['offsetWidth', 'clientWidth']) {
    member(name, {
      get(this: FakeElement) {
        return win.boxOf(this).width;
      },
    });
  }
  member('scrollWidth', { get: () => win.railLinks().length * RAIL_LINK });
  member('scrollLeft', { get: () => win.railX, set: (x: number) => win.scrollRail(x) });
  member('scrollTo', {
    value: (x?: number | ScrollToOptions) => {
      const left = typeof x === 'object' ? x.left : x;
      if (left !== undefined) win.scrollRail(left);
    },
  });

  return () => {
    intoView.mockRestore();
    box.mockRestore();
    for (const name of ELEMENT_MEMBERS) Reflect.deleteProperty(FakeElement.prototype, name);
    for (const name of WINDOW_MEMBERS) Reflect.deleteProperty(globalThis, name);
  };
}

/** Lets the address change, React draw and the timers and frames that follow run. */
async function drain(): Promise<void> {
  for (let turn = 0; turn < 5; turn++) {
    await settle();
    await vi.advanceTimersByTimeAsync(50);
  }
  await settle();
}

export interface Tab {
  page: ModePage;
  hash: () => string;
  /** How far down the page is scrolled, in px. */
  scrolled: () => number;
  /** Where the element starts and ends, measured from the window's top and left. */
  boxOf: (element: FakeElement) => Box;
  isInWindow: (element: FakeElement) => boolean;
  /** The person scrolls the page this far down; the page stops at its bottom. */
  scroll: (y: number) => Promise<void>;
  /** The person scrolls until the element is the second row of the window. */
  scrollTo: (element: FakeElement) => Promise<void>;
  /** Clicks the control; a link whose click is not cancelled is followed. */
  follow: (control: FakeElement) => Promise<void>;
  /** Types the address into the address bar. */
  type: (fragment: string) => Promise<void>;
  back: () => Promise<void>;
  forward: () => Promise<void>;
  /** The rail's link to this address. */
  railLink: (href: string) => FakeElement;
  close: () => Promise<void>;
}

export interface TabOptions {
  width?: number;
  now?: number;
  /** Queries seeded besides those of every screen, or in their place. */
  data?: [QueryKey, unknown][];
}

export const BOTTOM = Number.MAX_SAFE_INTEGER;

/** The App opened at the fragment, every screen's query seeded and no session live. */
export async function openTab(fragment: string, { width = 1280, now = NOW, data = [] }: TabOptions = {}): Promise<Tab> {
  const own: [QueryKey, unknown][] = [[['live'], { ...liveResponse([]), now }], [['week'], weekOfHome()], ...data];
  const seeded = new Map([...(await screenData()), ...own].map(([key, value]) => [key.join('/'), [key, value] as [QueryKey, unknown]]));
  const held: { win: FakeWindow | null; uninstall: () => void } = { win: null, uninstall: () => undefined };
  const page = await openMode(
    { kind: 'working' },
    async () => {
      fakeClockAndFrames();
      vi.setSystemTime(now);
      const fake: unknown = globalThis.document;
      if (!(fake instanceof FakeDocument)) throw new Error('the page is not the fake one');
      held.win = new FakeWindow(fake, width, fragment);
      held.uninstall = install(held.win, fake, width);
      return createElement((await import('../ui/App')).App);
    },
    now,
    [...seeded.values()],
  );
  const { win } = held;
  if (win === null) throw new Error('the tab has no window');
  await drain();

  const scroll = async (y: number): Promise<void> => {
    send('wheel');
    win.scrollToY(y);
    await drain();
  };
  return {
    page,
    hash: () => win.hash,
    scrolled: () => win.scrollY,
    boxOf: (element) => win.boxOf(element),
    isInWindow: (element) => {
      const { top, bottom, left, right } = win.boxOf(element);
      return top >= 0 && bottom <= HEIGHT && left >= 0 && right <= width;
    },
    scroll,
    scrollTo: (element) => scroll(win.boxOf(element).top + win.scrollY - ROW),
    follow: async (control) => {
      const document: FakeNode | null = control.ownerDocument;
      const clicks: FakeEvent[] = [];
      const keep = (event: FakeEvent): void => {
        clicks.push(event);
      };
      document?.addEventListener('click', keep);
      clickOn(control);
      document?.removeEventListener('click', keep);
      if (control.nodeName === 'A' && !clicks.some((event) => event.defaultPrevented)) win.navigate(control.getAttribute('href') ?? '');
      await drain();
    },
    type: async (address) => {
      win.navigate(address);
      await drain();
    },
    back: async () => {
      win.traverse(-1);
      await drain();
    },
    forward: async () => {
      win.traverse(1);
      await drain();
    },
    railLink: (href) => {
      const link = win.railLinks().find((e) => e.getAttribute('href') === href);
      if (link === undefined) throw new Error(`the rail has no link to ${href}`);
      return link;
    },
    close: async () => {
      await page.unmount();
      held.uninstall();
    },
  };
}

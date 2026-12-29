import type { QueryKey } from '@tanstack/react-query';
import { createElement, type ReactElement } from 'react';
import { vi } from 'vitest';
import { deliverNotices, elementsIn, FakeElement, type FakeNode, openPage, stubMatchMedia } from './fakePage';
import type { El } from './theme';

// Mounts a tree on the fake page of fakePage.ts and presses its buttons as a person does. The page keeps
// the attributes React writes, so what a screen reader is given can be read back. React, React Query and
// the components are the real ones; no server answers (a fetch is refused).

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

/** An element of the fake page as theme.ts reads one: its tag, its classes and its attribute names. */
export function elOf(element: FakeElement): El {
  return {
    tag: element.nodeName.toLowerCase(),
    classes: (element.getAttribute('class') ?? '').split(/\s+/).filter((c) => c !== ''),
    attrs: [...element.attributes.keys()],
  };
}

/** A table on the page: where it starts and ends in document order, the hovers in it and its shown text. */
export interface Region {
  /** Position of the table element among the page's elements, in document order. */
  start: number;
  /** Position of its last element. */
  end: number;
  /** Its figures' hovers: title attributes on Tip's span inside it, normalised; a meter's, a button's (a session's name) and any other element's title is not a figure's. */
  hovers: string[];
  /** The text a screen reader reads inside it, normalised. */
  text: string;
}

export interface Page {
  /** The text a screen reader reads from the page: text nodes outside hidden elements, joined by spaces, normalised. */
  text: () => string;
  /** Every table on the page, in document order. */
  tables: () => Region[];
  /** Where each button whose text holds the phrase sits among the page's elements, in document order. */
  places: (phrase: string) => number[];
  /** Every title attribute on the page, in document order, with the role of the element carrying it. */
  titles: () => { title: string; role: string | null }[];
  /** The elements around the first shown text node whose text holds `token`, innermost first; empty when none does. */
  around: (token: string) => El[];
  /** Clicks the `nth` button (0 first) whose text holds the phrase, as Enter on a focused button does, and lets React draw. */
  press: (phrase: string, nth?: number) => Promise<void>;
  /** Unmounts the tree and lets the queued work of React and React Query drain while the page is still in place. */
  unmount: () => Promise<void>;
}

/** Lets React draw and its queued work run: three turns of the event loop. */
export async function settle(): Promise<void> {
  for (let i = 0; i < 3; i++) await new Promise((resolve) => setImmediate(resolve));
}

/**
 * Takes a tree off the page and drops its queries. React finishes an unmount on a later tick and React Query tells its
 * readers on a later one still, so this resolves only when nothing is waiting: the caller unstubs the globals after it.
 */
export async function closeTree(unmount: () => void, client: { clear: () => void }): Promise<void> {
  unmount();
  client.clear();
  let delivered = true;
  while (delivered) {
    delivered = deliverNotices();
    await settle();
  }
}

function buttonsSaying(elements: FakeElement[], phrase: string): FakeElement[] {
  return elements.filter((element) => element.nodeName === 'BUTTON' && norm(element.textContent).includes(norm(phrase)));
}

/** Clicks the `nth` button (0 first) under the root whose text holds the phrase, as Enter on a focused button does, and lets React draw. */
export async function pressSaying(root: FakeElement, phrase: string, nth = 0): Promise<void> {
  const button = buttonsSaying(elementsIn(root), phrase)[nth];
  if (button === undefined) throw new Error(`no button number ${nth + 1} says "${phrase}"`);
  button.focus();
  button.fire('click');
  await settle();
}

/**
 * Mounts the tree on a fresh page in a wide window, the clock pinned at `now`. With `data`, those queries are seeded
 * and kept fresh, so a screen draws them and asks the refused server for nothing.
 */
export async function mount(tree: ReactElement, now: number, data?: [QueryKey, unknown][]): Promise<Page> {
  vi.stubGlobal('fetch', () => Promise.reject(new Error('no server answers in this test')));
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(now);
  const { page, createRoot, flushSync, QueryClient, QueryClientProvider } = await openPage();
  stubMatchMedia();

  const client = data === undefined ? new QueryClient() : new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  for (const [key, value] of data ?? []) client.setQueryData(key, value);
  const container = page.createElement('div');
  page.body.appendChild(container);
  const handle: unknown = container;
  const root = createRoot(handle as HTMLElement);
  root.render(createElement(QueryClientProvider, { client }, tree));
  await settle();

  return {
    text: () => norm(shownTextNodes(container).map((node) => node.nodeValue ?? '').join(' ')),
    tables: () => {
      const elements = elementsIn(container);
      return elements
        .filter((element) => element.nodeName === 'TABLE')
        .map((table) => {
          const inside = elementsIn(table);
          const start = elements.indexOf(table);
          return {
            start,
            end: start + inside.length - 1,
            hovers: inside
              .filter((element) => element.nodeName === 'SPAN' && element.hasAttribute('title') && element.getAttribute('role') !== 'meter')
              .map((element) => norm(element.getAttribute('title') ?? '')),
            text: norm(shownTextNodes(table).map((node) => node.nodeValue ?? '').join(' ')),
          };
        });
    },
    places: (phrase) => {
      const elements = elementsIn(container);
      return buttonsSaying(elements, phrase).map((button) => elements.indexOf(button));
    },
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
    press: (phrase, nth = 0) => pressSaying(container, phrase, nth),
    unmount: () => closeTree(() => flushSync(() => root.unmount()), client),
  };
}

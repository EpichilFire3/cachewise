import type { QueryKey } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { elOf, norm, settle } from './detailsRig';
import { type ModePage, openMode } from './displayModeRig';
import { elementsIn, FakeElement, type FakeNode, pointerOff, pointerOnto } from './fakePage';
import { NOW } from './shellFixtures';
import type { El } from './theme';

// A chart on the fake page of displayModeRig.ts in one display mode. Behaviour 16 and the ruling for
// charts: in Regular every bar, point, mark and marker of a chart opens its working in a popover on hover
// and on focus; in Accessible the chart's values table is printed under it. A popover is an element with
// the `popover` attribute; its triggers are the elements whose `aria-describedby` names its id. A working
// is the text of the popover while it is shown after a hover of its trigger. The caller restores storage
// and unstubs the globals in its own afterEach.

export type Mode = 'regular' | 'accessible';

/**
 * Mounts the tree in the mode, reads it and unmounts it before returning what was read. `build` imports
 * what it renders (dynamic import), so the components read the mode the storage holds.
 */
export async function inMode<T>(mode: Mode, build: () => Promise<ReactElement>, read: (page: ModePage) => T | Promise<T>, data?: [QueryKey, unknown][]): Promise<T> {
  const page = await openMode({ kind: 'working', mode }, build, NOW, data);
  try {
    return await read(page);
  } finally {
    await page.unmount();
  }
}

/** One trigger and the popover its aria-describedby names. */
export interface Trigger {
  element: FakeElement;
  popover: FakeElement;
}

/** Every element under the root tied by aria-describedby to a popover on the page, in document order. */
export function triggersIn(root: FakeElement): Trigger[] {
  const popovers = new Map<string, FakeElement>();
  for (const element of elementsIn(root.ownerDocument ?? root)) {
    const id = element.getAttribute('id');
    if (id !== null && element.hasAttribute('popover')) popovers.set(id, element);
  }
  return elementsIn(root).flatMap((element) => {
    const ids = String(element.getAttribute('aria-describedby') ?? '').split(/\s+/);
    const popover = ids.map((id) => popovers.get(id)).find((found) => found !== undefined);
    return popover === undefined ? [] : [{ element, popover }];
  });
}

/** The pointer moved onto the trigger: the text of its popover if that opened, else null; then the pointer leaves. */
export async function hoverWorking({ element, popover }: Trigger): Promise<string | null> {
  pointerOnto(element);
  await settle();
  const working = popover.matches(':popover-open') ? popover.textContent : null;
  pointerOff(element);
  await settle();
  return working;
}

/** The working each trigger under the root opens on hover, in document order; null where none opened. */
export async function workingsIn(root: FakeElement): Promise<(string | null)[]> {
  const workings: (string | null)[] = [];
  for (const trigger of triggersIn(root)) workings.push(await hoverWorking(trigger));
  return workings;
}

/** The texts that no working of the list holds. */
export function unshown(workings: (string | null)[], texts: string[]): string[] {
  return texts.filter((text) => !workings.some((working) => working?.includes(text) === true));
}

/** A tooltip as ticket #93 Behaviour 6 words it, "423,152 tokens. $0.85 to $1.32.", either part alone; the ends of a difference's range say less or more. */
const FIGURE_TIP =
  /^(?=.)(?:[\d,]+ (?:(?:more|fewer) )?tokens?\.)?\s*(?:(?:between )?[-+]?<?\$[\d.,]*\d(?: (?:less|more))? (?:to|and) [-+]?<?\$[\d.,]*\d(?: (?:less|more))?\.?)?$/i;

/** The tooltips shown that hold nothing, or anything but an exact token count and a dollar range; null is a hover that opened none. */
export const beyondFigure = (workings: (string | null)[]): string[] => workings.filter((working): working is string => working !== null && !FIGURE_TIP.test(working.trim()));

function hiddenElement(node: FakeNode): boolean {
  return node instanceof FakeElement && (node.hasAttribute('hidden') || node.getAttribute('aria-hidden') === 'true');
}

/** Text nodes a screen reader reaches: none inside a hidden or aria-hidden element. */
function readTextNodes(node: FakeNode): FakeNode[] {
  if (node.nodeType === 3) return [node];
  if (hiddenElement(node)) return [];
  return node.childNodes.flatMap(readTextNodes);
}

/** Lower case with no whitespace: text split over cells or text nodes compares the same. */
export const squash = (text: string): string => norm(text).replace(/\s/g, '');

/** What the tables under the root give a screen reader, squashed. */
export function tableText(root: FakeElement): string {
  const tables = elementsIn(root).filter((element) => element.nodeName === 'TABLE');
  return squash(tables.flatMap(readTextNodes).map((node) => node.nodeValue ?? '').join(' '));
}

/** The texts the tables under the root do not read out. */
export function unread(root: FakeElement, texts: string[]): string[] {
  const read = tableText(root);
  return texts.filter((text) => !read.includes(squash(text)));
}

/** How many elements under the root have the tag (upper case, as an HTML element's nodeName). */
export function countOf(root: FakeElement, tag: string): number {
  return elementsIn(root).filter((element) => element.nodeName === tag).length;
}

/** The elements around the first read text node whose text holds the token, innermost first; empty when none does. */
export function around(root: FakeElement, token: string): El[] {
  const hit = readTextNodes(root).find((node) => norm(node.nodeValue ?? '').includes(norm(token)));
  const path: El[] = [];
  for (let node = hit?.parentNode ?? null; node !== null && node !== root; node = node.parentNode) {
    if (node instanceof FakeElement) path.push(elOf(node));
  }
  return path;
}

import type { QueryKey } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { vi } from 'vitest';
import { holdsAt } from './controlRig';
import { norm } from './detailsRig';
import { type ModePage, openMode } from './displayModeRig';
import { FakeElement, type FakeNode } from './fakePage';
import { bothSheets, compoundCovers, type El, heavier, weightOf } from './theme';

// A screen on the fake page in a window of a given width, and what a reader sees of it there: matchMedia answers for the
// width, and an element is hidden when a rule of the two stylesheets that holds at the width hides it. Selectors are
// matched on the mounted tree, so a column hidden by its place in the row is read too. The caller unmounts its pages, then
// restores storage, the globals and the timers.

/** Mounts what `build` imports in a window this wide. */
export function openAtWidth(width: number, build: () => Promise<ReactElement>, now: number, data: [QueryKey, unknown][]): Promise<ModePage> {
  const inWindow = (): Promise<ReactElement> => {
    const others = globalThis.matchMedia;
    vi.stubGlobal('innerWidth', width);
    vi.stubGlobal('matchMedia', (media: string) => (/width/.test(media) ? { ...others(media), matches: holdsAt(media, width) } : others(media)));
    return build();
  };
  return openMode({ kind: 'working' }, inWindow, now, data);
}

function parentOf(element: FakeElement): FakeElement | null {
  return element.parentNode instanceof FakeElement ? element.parentNode : null;
}

function siblingsOf(element: FakeElement): FakeElement[] {
  return (element.parentNode?.childNodes ?? []).filter((node): node is FakeElement => node instanceof FakeElement);
}

/** What :empty asks: no element and no text inside; a comment or a text of no length does not count, white space does. */
const isEmpty = (element: FakeElement): boolean => element.childNodes.every((node) => !(node instanceof FakeElement) && node.textContent === '');

// compoundCovers passes over :empty but honours attributes, inside :is, :where and :not as well, so covers() puts :empty to
// it as this attribute, which only an empty element is read with.
const EMPTY = 'rig-empty';

function readElement(element: FakeElement): El {
  const values = Object.fromEntries([...element.attributes, ...(isEmpty(element) ? [[EMPTY, ''] as const] : [])].map(([name, value]) => [name, String(value)]));
  return { tag: element.nodeName.toLowerCase(), classes: (values['class'] ?? '').split(/\s+/).filter((c) => c !== ''), attrs: Object.keys(values), values };
}

const STATE = /:(?:hover|focus|active|disabled|checked|target|popover-open|open)/;
const PLACE = /:(first|last|only|nth|nth-last)-(child|of-type)(?:\((\d+)\))?/g;

/** Whether the element stands where the compound's :first-child, :nth-child(2) and the like ask. */
function standsAt(compound: string, element: FakeElement): boolean {
  return [...compound.matchAll(PLACE)].every(([, which, kind, count]) => {
    const row = siblingsOf(element).filter((e) => kind === 'child' || e.nodeName === element.nodeName);
    const at = row.indexOf(element);
    if (which === 'first') return at === 0;
    if (which === 'last') return at === row.length - 1;
    if (which === 'only') return row.length === 1;
    return which === 'nth' ? at === Number(count) - 1 : at === row.length - Number(count);
  });
}

function covers(compound: string, element: FakeElement): boolean {
  if (STATE.test(compound.replace(/:not\((?:[^()]|\([^()]*\))*\)/g, ''))) return false;
  if (compound.includes(':root') && element.nodeName !== 'HTML') return false;
  return standsAt(compound, element) && compoundCovers(compound.replace(/:empty(?![\w-])/g, `[${EMPTY}]`), readElement(element));
}

interface Part {
  /** How this compound is tied to the one before it: a space, >, + or ~. */
  tie: string;
  compound: string;
}

function partsOf(selector: string): Part[] {
  const parts: Part[] = [{ tie: ' ', compound: '' }];
  let depth = 0;
  for (const ch of selector.trim().replace(/\s*([>+~])\s*(?![^([]*[)\]])/g, '$1')) {
    if ('(['.includes(ch)) depth++;
    if (')]'.includes(ch)) depth--;
    const last = parts.at(-1);
    if (depth === 0 && /[\s>+~]/.test(ch)) parts.push({ tie: /\s/.test(ch) ? ' ' : ch, compound: '' });
    else if (last !== undefined) last.compound += ch;
  }
  return parts.filter(({ compound }) => compound !== '');
}

function reaches(parts: Part[], element: FakeElement): boolean {
  const own = parts.at(-1);
  if (own === undefined || !covers(own.compound, element)) return false;
  const rest = parts.slice(0, -1);
  if (rest.length === 0) return true;
  const before = siblingsOf(element).slice(0, siblingsOf(element).indexOf(element));
  if (own.tie === '+') return before.slice(-1).some((e) => reaches(rest, e));
  if (own.tie === '~') return before.some((e) => reaches(rest, e));
  for (let at = parentOf(element); at !== null; at = parentOf(at)) {
    if (reaches(rest, at)) return true;
    if (own.tie === '>') return false;
  }
  return false;
}

const GENERATED = /::?(before|after)$/;

/** The value the stylesheets give the element, or what its ::before or ::after generates, for the first of the properties to win at the width. */
export function givenAt(element: FakeElement, props: string[], width: number, generated: 'before' | 'after' | null = null): string | undefined {
  return bothSheets
    .filter((rule) => rule.decls.some(([prop]) => props.includes(prop)) && holdsAt(rule.media, width))
    .flatMap((rule, order) => {
      const weight = rule.selectors
        .filter((selector) => (GENERATED.exec(selector)?.[1] ?? null) === generated && (generated !== null || !selector.includes('::')))
        .map((selector) => selector.replace(GENERATED, ''))
        .filter((selector) => reaches(partsOf(selector), element))
        .map(weightOf)
        .sort(heavier)
        .at(-1);
      return weight === undefined ? [] : [{ weight, order, decls: rule.decls }];
    })
    .sort((a, b) => heavier(a.weight, b.weight) || a.order - b.order)
    .flatMap(({ decls }) => decls.filter(([prop]) => props.includes(prop)))
    .at(-1)?.[1];
}

/** Whether the element itself is hidden at the width, whatever stands around it. */
function isHidden(element: FakeElement, width: number): boolean {
  if (element.hasAttribute('hidden') || element.hasAttribute('popover') || element.style['display'] === 'none') return true;
  const clip = givenAt(element, ['clip', 'clip-path'], width) ?? 'auto';
  return givenAt(element, ['display'], width) === 'none' || givenAt(element, ['visibility'], width) === 'hidden' || !['auto', 'none'].includes(clip);
}

/** Whether a reader sees the element at the width: neither it nor anything around it is hidden. */
export function isShown(element: FakeElement, width: number): boolean {
  for (let at: FakeElement | null = element; at !== null; at = parentOf(at)) if (isHidden(at, width)) return false;
  return true;
}

/** The words of a content value: its quoted strings and the attributes it prints. */
function printed(content: string | undefined, element: FakeElement): string {
  return [...(content ?? '').matchAll(/"([^"]*)"|'([^']*)'|attr\(\s*([\w-]+)[^)]*\)/g)].map((m) => m[1] ?? m[2] ?? element.getAttribute(m[3] ?? '') ?? '').join('');
}

function wordsAt(node: FakeNode, width: number): string {
  if (node.nodeType === 3) return node.nodeValue ?? '';
  if (!(node instanceof FakeElement) || isHidden(node, width)) return '';
  const [before, after] = (['before', 'after'] as const).map((which) => printed(givenAt(node, ['content'], width, which), node));
  return [before, ...node.childNodes.map((child) => wordsAt(child, width)), after].join(' ');
}

/** What a reader sees of the element at the width, generated text included, lower case. */
export const readAt = (element: FakeElement, width: number): string => (isShown(element, width) ? norm(wordsAt(element, width)) : '');

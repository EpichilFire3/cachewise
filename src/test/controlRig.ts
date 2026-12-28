import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Icon, type IconName } from '../ui/components/Icon';
import { Shell } from '../ui/Shell';
import { renderSeeded } from './screens';
import { NOW } from './shellFixtures';
import { bothSheets, type El, elementAt, elementWithValues, openAncestors, resolve, splitTop } from './theme';
import { selects } from './timeAxisRig';

// What the two stylesheets give an element of rendered markup at a window width, and in a state: hovered, pressed,
// focused by keyboard, or disabled. The suite has no layout, so a size is the value a rule declares. An element is
// read as its chain: itself with the elements around it, outermost first. Callers restore real timers.

/** The desktop width the spec measures at. */
export const WIDE = 1440;

export type State = 'hover' | 'active' | 'focus-visible';

const REM = 16;

function lengthPx(text: string): number {
  const length = /^(-?\d*\.?\d+)(px|rem|em)?$/.exec(text.trim());
  if (length === null) return Number.NaN;
  return Number(length[1]) * (length[2] === 'rem' || length[2] === 'em' ? REM : 1);
}

/** A declared size in px; NaN for a value that is no length. */
export function pixels(value: string): number {
  const max = /^max\((.*)\)$/.exec(value.trim())?.[1];
  return max === undefined ? lengthPx(value) : Math.max(...splitTop(max, ',').map(lengthPx));
}

const COMPARE: Record<string, (a: number, b: number) => boolean> = {
  '<=': (a, b) => a <= b,
  '<': (a, b) => a < b,
  '>=': (a, b) => a >= b,
  '>': (a, b) => a > b,
};

/** Whether a media query holds on a screen this wide with a mouse and no motion or contrast preference. */
function holdsAt(media: string | null, width: number): boolean {
  if (media === null) return true;
  return splitTop(media.replace(/^@media\s*/i, '').toLowerCase(), ',').some((query) => {
    if (/print|prefers-|forced-colors|hover\s*:\s*none|pointer\s*:\s*coarse/.test(query)) return false;
    const named = [...query.matchAll(/(min|max)-width\s*:\s*([\d.]+(?:px|rem|em))/g)].map((m) => (m[1] === 'min' ? width >= lengthPx(m[2] ?? '') : width <= lengthPx(m[2] ?? '')));
    const after = [...query.matchAll(/\bwidth\s*(<=|>=|<|>)\s*([\d.]+(?:px|rem|em))/g)].map((m) => COMPARE[m[1] ?? '']?.(width, lengthPx(m[2] ?? '')) ?? false);
    const before = [...query.matchAll(/([\d.]+(?:px|rem|em))\s*(<=|>=|<|>)\s*width/g)].map((m) => COMPARE[m[2] ?? '']?.(lengthPx(m[1] ?? ''), width) ?? false);
    return [...named, ...after, ...before].every(Boolean);
  });
}

/** The document's root, around every chain and no part of it: the one element a :root rule reaches. */
const ROOT = elementWithValues('<html data-document-root="">');

const BEFORE = /::before$/;

/**
 * The selector as `selects` reads it, with the state taken as given; null when it asks for something the element is not.
 * With `isBefore`, only a selector of the element's ::before is read, as one of the element itself.
 */
function inState(selector: string, state: State | undefined, isBefore: boolean): string | null {
  if (isBefore && !BEFORE.test(selector)) return null;
  const own = isBefore ? selector.replace(BEFORE, '') : selector;
  if (/::|:(?:first|last|nth|only|empty)/.test(own)) return null;
  if (state !== undefined && !own.includes(`:${state}`)) return null;
  const given = state === 'active' ? /:(?:active|hover)(?![\w-])/g : new RegExp(`:${state ?? 'no-state'}(?![\\w-])`, 'g');
  return own
    .replace(/:root(?![\w-])/g, '[data-document-root]')
    .replace(/:has\([^()]*disabled[^()]*\)/g, '[data-holds-disabled]')
    .replace(/:disabled/g, '[disabled]')
    .replace(/:enabled/g, ':not([disabled])')
    .replace(given, '')
    .split(/\s+(?![^(]*\))/)
    .map((compound) => (compound === '' ? '*' : compound))
    .join(' ');
}

/** The weight a browser gives the selector: ids, then classes, attributes and states, then tags. */
function weightOf(selector: string): number {
  const counted = selector.replace(/:where\((?:[^()]|\([^()]*\))*\)/g, '').replace(/:(?:is|not|has)\(((?:[^()]|\([^()]*\))*)\)/g, (_m, inner: string) => splitTop(inner, ',')[0] ?? '');
  const attributes = counted.match(/\[[^\]]*\]/g) ?? [];
  const rest = counted.replace(/\[[^\]]*\]/g, '');
  const ids = rest.match(/#[\w-]+/g) ?? [];
  const classes = rest.match(/[.:][\w-]+/g) ?? [];
  const tags = rest.match(/(?:^|[\s>+~])[a-z][\w-]*/gi) ?? [];
  return ids.length * 10_000 + (attributes.length + classes.length) * 100 + tags.length;
}

/**
 * The declarations that reach the last element of the chain, the winning ones last; an empty chain is the document's
 * root. With a state, only those the state brings; with `wanted`, only the properties it accepts; with `isBefore`,
 * those of the element's ::before instead of its own.
 */
export function declarationsAt(chain: El[], width = WIDE, state?: State, wanted: (prop: string) => boolean = () => true, isBefore = false): [string, string][] {
  return bothSheets
    .map(({ selectors, media, decls }) => ({ selectors, media, decls: decls.filter(([prop]) => wanted(prop)) }))
    .map((rule, order) => {
      const weights = rule.decls.length > 0 && holdsAt(rule.media, width)
        ? rule.selectors.flatMap((selector) => {
            const read = inState(selector, state, isBefore);
            return read !== null && selects(read, [ROOT, ...chain]) ? [weightOf(read)] : [];
          })
        : [];
      return { weight: Math.max(-1, ...weights), order, decls: rule.decls };
    })
    .filter(({ weight }) => weight >= 0)
    .sort((a, b) => a.weight - b.weight || a.order - b.order)
    .flatMap(({ decls }) => decls);
}

/** The document's root alone, then the chain down to each of its elements. */
const downTo = (chain: El[]): El[][] => [[], ...chain.map((_el, i) => chain.slice(0, i + 1))];

/** The custom properties the last element of the chain sees, those of the document's root included. */
function varsAt(chain: El[], width: number): Record<string, string> {
  const seen = downTo(chain).flatMap((part) => declarationsAt(part, width, undefined, (prop) => prop.startsWith('--')));
  return Object.fromEntries(seen.map(([prop, value]) => [prop.slice(2), value.toLowerCase()]));
}

/**
 * The value the element, or with `isBefore` its ::before, is given for the first of the properties to win, var()
 * resolved; undefined when no rule gives one.
 */
export function valueAt(chain: El[], props: string[], width = WIDE, isBefore = false): string | undefined {
  const value = declarationsAt(chain, width, undefined, (prop) => props.includes(prop), isBefore).at(-1)?.[1].toLowerCase();
  if (value === undefined || !value.includes('var(')) return value;
  return resolve(value, varsAt(chain, width)).trim();
}

/** The value of an inherited property: the element's own, else the nearest one around it. */
export function inheritedAt(chain: El[], props: string[], width = WIDE): string | undefined {
  return downTo(chain).map((part) => valueAt(part, props, width)).filter((value) => value !== undefined).at(-1);
}

/** The chain of the element whose opening tag starts there. */
export const chainAt = (markup: string, at: number): El[] => [
  ...openAncestors(markup, at, elementWithValues),
  elementWithValues(/^<[^>]*>/.exec(markup.slice(at))?.[0] ?? ''),
];

export interface Placed {
  open: string;
  at: number;
  /** The element's whole markup. */
  whole: string;
}

/** Every element with one of the tags, in document order. */
export const elementsNamed = (markup: string, tags: string[]): Placed[] =>
  [...markup.matchAll(new RegExp(`<(?:${tags.join('|')})(?![\\w-])[^>]*>`, 'g'))].map((m) => ({ open: m[0], at: m.index ?? 0, whole: elementAt(markup, m.index ?? 0) }));

/** The elements around the main content of a screen, and the main element itself, in a display mode. */
export function mainChain(mode: 'regular' | 'accessible' = 'regular'): El[] {
  const markup = renderSeeded([], createElement(Shell, { route: { name: 'notFound' } }), NOW).replace('data-mode="regular"', `data-mode="${mode}"`);
  if (!markup.includes(`data-mode="${mode}"`)) throw new Error('the shell carries no display mode');
  const main = elementsNamed(markup, ['main'])[0];
  if (main === undefined) throw new Error('the shell has no main content');
  return chainAt(markup, main.at);
}

/** The drawing inside the first svg of the markup; empty when there is none. */
export const shapeIn = (markup: string): string => /<svg\b[^>]*>([\s\S]*?)<\/svg>/.exec(markup)?.[1] ?? '';

/** The drawing of a named icon of the set. */
export function shapeOf(name: IconName): string {
  const shape = shapeIn(renderToStaticMarkup(createElement(Icon, { name })));
  if (shape === '') throw new Error(`the icon ${name} draws nothing`);
  return shape;
}

const NO_FILL = ['none', 'transparent', 'inherit', 'initial', 'unset'];

/** The background the element is filled with, or null when it has none. */
export function fillAt(chain: El[], width = WIDE): string | null {
  const value = valueAt(chain, ['background', 'background-color'], width);
  return value === undefined || NO_FILL.includes(value) ? null : value;
}

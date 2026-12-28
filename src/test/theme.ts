import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Readers for the theme's contracts the bundle names: the stylesheet src/ui/styles.css and the page
// index.html, read as text, and rendered markup. The stylesheet is parsed only as far as rules,
// declarations and the media query each rule sits in. Nothing here imports an application module.

export function readRepoFile(relative: string): string {
  return readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');
}

export interface Rule {
  selectors: string[];
  decls: [string, string][];
  /** The prelude of the enclosing @media, or null for an unconditional rule. */
  media: string | null;
}

/** Splits on sep where it is outside parentheses and quotes. */
export function splitTop(text: string, sep: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote = '';
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charAt(i);
    if (quote !== '') {
      if (ch === quote) quote = '';
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '(') {
      depth++;
    } else if (ch === ')') {
      depth--;
    } else if (ch === sep && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts.map((p) => p.trim()).filter((p) => p !== '');
}

interface Block {
  prelude: string;
  body: string;
}

function blocksOf(text: string): Block[] {
  const out: Block[] = [];
  let depth = 0;
  let quote = '';
  let preludeStart = 0;
  let bodyStart = 0;
  let prelude = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text.charAt(i);
    if (quote !== '') {
      if (ch === quote) quote = '';
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '{') {
      if (depth === 0) {
        prelude = text.slice(preludeStart, i).trim();
        bodyStart = i + 1;
      }
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        out.push({ prelude, body: text.slice(bodyStart, i) });
        preludeStart = i + 1;
      }
    } else if (ch === ';' && depth === 0) {
      preludeStart = i + 1;
    }
  }
  return out;
}

function declarationsOf(body: string): [string, string][] {
  const decls: [string, string][] = [];
  for (const part of splitTop(body, ';')) {
    const at = part.indexOf(':');
    if (at > 0) decls.push([part.slice(0, at).trim().toLowerCase(), part.slice(at + 1).replace(/!important/i, '').trim()]);
  }
  return decls;
}

export function rulesOf(text: string): Rule[] {
  const rules: Rule[] = [];
  const walk = (inner: string, media: string | null): void => {
    for (const block of blocksOf(inner)) {
      if (block.prelude.startsWith('@media')) walk(block.body, block.prelude);
      else if (block.prelude.startsWith('@supports') || block.prelude.startsWith('@layer')) walk(block.body, media);
      else if (!block.prelude.startsWith('@')) rules.push({ selectors: splitTop(block.prelude, ','), decls: declarationsOf(block.body), media });
    }
  };
  walk(text, null);
  return rules;
}

/** A stylesheet's text with its comments removed. */
export function withoutComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '');
}

/** The theme's stylesheet without comments. */
export const css = withoutComments(readRepoFile('../ui/styles.css'));

export const rules = rulesOf(css);

/** The rules of another stylesheet, relative to src/test, read as styles.css is: shell.css, say. */
export function sheetRules(relative: string): Rule[] {
  return rulesOf(withoutComments(readRepoFile(relative)));
}

/** The rules of the theme's stylesheet followed by the shell's, in file order. */
export const bothSheets: Rule[] = [...rules, ...sheetRules('../ui/shell.css')];

export const unconditional = (rule: Rule): boolean => rule.media === null;

export function inMedia(query: RegExp): (rule: Rule) => boolean {
  return (rule) => rule.media !== null && query.test(rule.media);
}

const ROOT_SELECTORS = [':root', 'html'];

/** Custom properties declared on the root rule(s) the scope selects, without the leading --, values lower case. */
export function rootVars(scope: (rule: Rule) => boolean): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const rule of rules.filter(scope)) {
    if (!rule.selectors.some((s) => ROOT_SELECTORS.includes(s))) continue;
    for (const [prop, value] of rule.decls) if (prop.startsWith('--')) vars[prop.slice(2)] = value.toLowerCase();
  }
  return vars;
}

/** Replaces var(--name[, fallback]) with the value of name, recursively. */
export function resolve(value: string, vars: Record<string, string>, depth = 0): string {
  return value.replace(/var\(\s*--([\w-]+)\s*(?:,\s*([^()]*))?\)/g, (_m, name: string, fallback: string | undefined) => {
    const found = vars[name] ?? fallback ?? '';
    return depth > 8 ? found : resolve(found, vars, depth + 1);
  });
}

/** Words of a declaration value, a function call kept whole: "2px solid var(--accent)". */
export function words(value: string): string[] {
  return value.toLowerCase().match(/[^\s(]+(\([^)]*\))?/g) ?? [];
}

/** The compound selector after the last combinator. */
export function lastCompound(selector: string): string {
  let depth = 0;
  for (let i = selector.length - 1; i >= 0; i--) {
    const ch = selector.charAt(i);
    if (ch === ')') depth++;
    else if (ch === '(') depth--;
    else if (depth === 0 && /[\s>+~]/.test(ch)) return selector.slice(i + 1);
  }
  return selector;
}

/** A selector's specificity: ids, classes with attributes and pseudo-classes, and tags with pseudo-elements. */
export type Weight = [number, number, number];

const FUNCTIONAL = /:(where|is|not|has)\(((?:[^()]|\([^()]*\))*)\)/g;

export const heavier = (a: Weight, b: Weight): number => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

/** The weight a browser gives the selector: :where() none, :is(), :not() and :has() that of their heaviest argument. */
export function weightOf(selector: string): Weight {
  let ids = 0;
  let classes = 0;
  let tags = 0;
  const rest = selector.replace(FUNCTIONAL, (_match, name: string, args: string) => {
    if (name !== 'where') {
      const widest: Weight = splitTop(args, ',').map(weightOf).sort(heavier).at(-1) ?? [0, 0, 0];
      ids += widest[0];
      classes += widest[1];
      tags += widest[2];
    }
    return '';
  });
  const count = (text: string, pattern: RegExp): number => (text.match(pattern) ?? []).length;
  const noAttrs = rest.replace(/\[[^\]]*\]/g, '');
  const noElements = noAttrs.replace(/::[\w-]+(\([^)]*\))?/g, '');
  const noPseudo = noElements.replace(/:[\w-]+(\([^)]*\))?/g, '');
  ids += count(noPseudo, /#[\w-]+/g);
  classes += count(rest, /\[[^\]]*\]/g) + count(noElements, /:[\w-]+(\([^)]*\))?/g) + count(noPseudo, /\.[\w-]+/g);
  tags += count(noAttrs, /::[\w-]+/g);
  tags += noPseudo
    .replace(/[#.][\w-]+/g, '')
    .split(/[\s>+~]+/)
    .filter((part) => /^[a-zA-Z]/.test(part)).length;
  return [ids, classes, tags];
}

/** An element as markup shows it: tag, classes and attribute names. */
export interface El {
  tag: string;
  classes: string[];
  attrs: string[];
  /** Attribute values, lower-case names, when the reader asked for them; compoundCovers then honours them. */
  values?: Record<string, string>;
}

const ATTRIBUTE = /\s([\w:-]+)(?:="([^"]*)")?/g;

export function elementOf(openTag: string): El {
  const tag = (/^<([a-zA-Z][\w-]*)/.exec(openTag)?.[1] ?? '').toLowerCase();
  const attrs = [...openTag.matchAll(ATTRIBUTE)].map((m) => (m[1] ?? '').toLowerCase());
  const classes = (/\sclass="([^"]*)"/.exec(openTag)?.[1] ?? '').split(/\s+/).filter((c) => c !== '');
  return { tag, classes, attrs };
}

/** The element an opening tag starts, its attribute values read as well. */
export function elementWithValues(openTag: string): El {
  const values: Record<string, string> = {};
  for (const m of openTag.matchAll(ATTRIBUTE)) if (m[2] !== undefined) values[(m[1] ?? '').toLowerCase()] = m[2];
  return { ...elementOf(openTag), values };
}

const GROUP = /:(?:is|where)\(((?:[^()]|\([^()]*\))*)\)/g;
const NOT = /:not\(((?:[^()]|\([^()]*\))*)\)/g;
const PSEUDO = /::?[\w-]+(?:\((?:[^()]|\([^()]*\))*\))?/g;
const ATTR = /\[\s*([\w:-]+)\s*(?:([~|^$*]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\]\s]*)))?\s*\]/g;

/** An attribute selector against known values: [a="v"] wants that value, any other form the attribute present. */
function attrHolds(values: Record<string, string>, match: RegExpMatchArray): boolean {
  const actual = values[(match[1] ?? '').toLowerCase()];
  if (match[2] === '=') return actual === (match[3] ?? match[4] ?? match[5]);
  return actual !== undefined;
}

/**
 * Whether a compound selector matches the element, pseudo-classes other than :is and :where ignored.
 * For an element read with its values, ids, attribute values and :not are honoured too.
 */
export function compoundCovers(compound: string, el: El): boolean {
  const groups = [...compound.matchAll(GROUP)].map((m) => splitTop(m[1] ?? '', ','));
  if (el.values === undefined) {
    const rest = compound.replace(GROUP, '').replace(PSEUDO, '');
    const tag = /^([a-zA-Z][\w-]*|\*)/.exec(rest)?.[1]?.toLowerCase();
    const classes = [...rest.matchAll(/\.([\w-]+)/g)].map((m) => m[1] ?? '');
    const attrs = [...rest.matchAll(/\[\s*([\w:-]+)/g)].map((m) => (m[1] ?? '').toLowerCase());
    return (
      (tag === undefined || tag === '*' || tag === el.tag) &&
      classes.every((c) => el.classes.includes(c)) &&
      attrs.every((a) => el.attrs.includes(a)) &&
      groups.every((g) => g.some((s) => compoundCovers(lastCompound(s), el)))
    );
  }
  const values = el.values;
  const negated = [...compound.matchAll(NOT)].map((m) => splitTop(m[1] ?? '', ','));
  const rest = compound.replace(GROUP, '').replace(NOT, '').replace(PSEUDO, '');
  const bare = rest.replace(/\[[^\]]*\]/g, '');
  const tag = /^([a-zA-Z][\w-]*|\*)/.exec(bare)?.[1]?.toLowerCase();
  const classes = [...bare.matchAll(/\.([\w-]+)/g)].map((m) => m[1] ?? '');
  const ids = [...bare.matchAll(/#([\w-]+)/g)].map((m) => m[1] ?? '');
  return (
    (tag === undefined || tag === '*' || tag === el.tag) &&
    classes.every((c) => el.classes.includes(c)) &&
    ids.every((id) => values.id === id) &&
    [...rest.matchAll(ATTR)].every((m) => attrHolds(values, m)) &&
    groups.every((g) => g.some((s) => compoundCovers(lastCompound(s), el))) &&
    negated.every((g) => !g.some((s) => compoundCovers(lastCompound(s), el)))
  );
}

/** True when the compound carries no state pseudo-class (:hover, :disabled, ...); :is, :where and :not are allowed. */
function stateless(compound: string): boolean {
  return !compound.replace(/:(?:is|where|not)\((?:[^()]|\([^()]*\))*\)/g, '').includes(':');
}

/**
 * Rules in `scope`, by default the unconditional ones, whose last compound covers the element and
 * passes `allowed`, by default a stateless compound; a caller that accepts some pseudo-classes
 * passes its own test, one that reads rules inside an @media as well passes its own scope. The rules
 * read are styles.css's unless `from` gives others.
 */
export function rulesCovering(
  el: El,
  allowed: (compound: string) => boolean = stateless,
  scope: (rule: Rule) => boolean = unconditional,
  from: Rule[] = rules,
): Rule[] {
  if (el.tag === '') return [];
  return from.filter(
    (rule) =>
      scope(rule) &&
      rule.selectors.some((s) => {
        const compound = lastCompound(s);
        return allowed(compound) && compoundCovers(compound, el);
      }),
  );
}

/**
 * Rules in scope covering the element through a selector whose last compound names the class itself, so
 * a reset on `*` or a bare tag rule is not read as the class's own declaration.
 */
export function ownRules(el: El, cls: string, scope: (rule: Rule) => boolean = unconditional, from: Rule[] = rules): Rule[] {
  const own = new RegExp(`\\.${cls}(?![\\w-])`);
  return rulesCovering(el, undefined, scope, from).filter((rule) =>
    rule.selectors.some((s) => {
      const compound = lastCompound(s);
      return own.test(compound) && compoundCovers(compound, el);
    }),
  );
}

/** Values of the given properties across the rules, lower case. */
export function declared(from: Rule[], props: string[]): string[] {
  return from.flatMap((rule) => rule.decls.filter(([p]) => props.includes(p)).map(([, v]) => v.toLowerCase()));
}

/** Whether the element is kept from a reader: hidden, aria-hidden, or hidden by a rule of the theme. */
export function hides(el: El): boolean {
  const covering = rulesCovering(el);
  return (
    el.attrs.includes('hidden') ||
    el.attrs.includes('aria-hidden') ||
    declared(covering, ['display']).includes('none') ||
    declared(covering, ['visibility']).includes('hidden') ||
    declared(covering, ['clip', 'clip-path']).some((v) => !['auto', 'none'].includes(v))
  );
}

/** A #rgb or #rrggbb colour as six lower-case hex digits. */
export function hexOf(value: string): string {
  const digits = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim())?.[1];
  if (digits === undefined) throw new Error(`not a hex colour: '${value}'`);
  return (digits.length === 3 ? [...digits].map((d) => d + d).join('') : digits).toLowerCase();
}

/** sRGB channels of a hex colour, each 0 to 1. */
export function rgbOf(value: string): [number, number, number] {
  const full = hexOf(value);
  const channel = (at: number): number => parseInt(full.slice(at, at + 2), 16) / 255;
  return [channel(0), channel(2), channel(4)];
}

/** WCAG 2 relative luminance of a #rgb or #rrggbb colour. */
export function luminance(value: string): number {
  const [r, g, b] = rgbOf(value).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
}

/** WCAG 2 contrast ratio of two hex colours. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
}

/** The first opening tag in the markup. */
export function firstOpenTag(markup: string): string {
  return /<[a-zA-Z][\w-]*\b[^>]*>/.exec(markup)?.[0] ?? '';
}

/** The whole element whose opening tag starts at `start`, nested elements of the same tag balanced. */
export function elementAt(markup: string, start: number): string {
  const tag = /^<([a-zA-Z][\w-]*)/.exec(markup.slice(start))?.[1] ?? '';
  const re = new RegExp(`<(/?)${tag}\\b[^>]*?(/?)>`, 'g');
  re.lastIndex = start;
  let depth = 0;
  for (let m = re.exec(markup); m !== null; m = re.exec(markup)) {
    if (m[2] === '/' && depth === 0) return markup.slice(start, re.lastIndex);
    if (m[2] !== '/') depth += m[1] === '/' ? -1 : 1;
    if (depth === 0) return markup.slice(start, re.lastIndex);
  }
  return markup.slice(start);
}

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);

/**
 * The elements still open where `index` falls in the markup, outermost first. Each is read by `read`,
 * by default elementOf; a caller that matches selectors with ids or attribute values passes elementWithValues.
 */
export function openAncestors(markup: string, index: number, read: (openTag: string) => El = elementOf): El[] {
  const stack: { name: string; el: El }[] = [];
  for (const m of markup.slice(0, index).matchAll(/<(\/?)([a-zA-Z][\w-]*)\b[^>]*?(\/?)>/g)) {
    const name = (m[2] ?? '').toLowerCase();
    if (m[1] === '/') {
      const at = stack.map((e) => e.name).lastIndexOf(name);
      if (at >= 0) stack.splice(at);
    } else if (m[3] !== '/' && !VOID.has(name)) {
      stack.push({ name, el: read(m[0]) });
    }
  }
  return stack.map((e) => e.el);
}

/** The first element in the markup carrying the class token chart, the drawing itself and not its wrapper. */
export function chartElement(markup: string): El {
  const tags = markup.match(/<[a-zA-Z][\w-]*\b[^>]*>/g) ?? [];
  return tags.map(elementOf).find((e) => e.classes.includes('chart')) ?? elementOf('');
}

/** Every class named in the markup. */
export function classesIn(markup: string): string[] {
  return [...markup.matchAll(/\sclass="([^"]*)"/g)].flatMap((m) => (m[1] ?? '').split(/\s+/)).filter((c) => c !== '');
}

/** The value of an attribute in an opening tag. */
export function attrOf(openTag: string, name: string): string | undefined {
  return new RegExp(`\\s${name}="([^"]*)"`).exec(openTag)?.[1];
}

/** Buttons in the markup: opening tag, inner markup and where the opening tag starts. */
export function buttonsIn(markup: string): { tag: string; inner: string; index: number }[] {
  return [...markup.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/g)].map((m) => ({
    tag: firstOpenTag(m[0]),
    inner: m[1] ?? '',
    index: m.index ?? 0,
  }));
}

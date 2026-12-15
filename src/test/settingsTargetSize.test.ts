import { afterEach, describe, expect, it, vi } from 'vitest';
import { removeTempDirs } from './jsonl';
import { textOf } from './liveFixtures';
import { shellScreen } from './shellScreens';
import { attrOf, declared, elementAt, elementOf, lastCompound, readRepoFile, resolve, rootVars, rules, rulesOf, splitTop, unconditional, type Rule } from './theme';

// Ticket #25, criterion 4 (WCAG 2.5.8): every input on the Settings screen is at least 24 by 24 pixels,
// or sits inside a label of that size; the ticket names the two checkboxes and the minutes field, and
// the select is an input of the same screen. The suite has no layout, so sizes are read from the rules
// of styles.css and shell.css that cover each control (Ruling in the ledger): a declared height of at
// least 24px and, for a checkbox or radio, a declared width of at least 24px (a number field or select
// with no declared width keeps its intrinsic width); or an enclosing label with a display other than
// inline, a declared height of at least 24px and text of its own. rem and em count 16px.

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

const sheets: Rule[] = [...rules, ...rulesOf(readRepoFile('../ui/shell.css').replace(/\/\*[\s\S]*?\*\//g, ''))].filter(unconditional);
const vars = rootVars(unconditional);

const HEIGHTS = ['height', 'min-height', 'block-size', 'min-block-size'];
const WIDTHS = ['width', 'min-width', 'inline-size', 'min-inline-size'];

const GROUP = /:(?:is|where)\(((?:[^()]|\([^()]*\))*)\)/g;
const NOT = /:not\(((?:[^()]|\([^()]*\))*)\)/g;
const PSEUDO = /::?[\w-]+(?:\((?:[^()]|\([^()]*\))*\))?/g;
const ATTR = /\[\s*([\w:-]+)\s*(?:([~|^$*]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\]\s]*)))?\s*\]/g;

/** A compound with no state or pseudo-element left once :is, :where and :not are set aside. */
function stateless(compound: string): boolean {
  return !compound.replace(GROUP, '').replace(NOT, '').includes(':');
}

function attrHolds(openTag: string, match: RegExpMatchArray): boolean {
  const actual = attrOf(openTag, match[1] ?? '');
  const wanted = match[3] ?? match[4] ?? match[5];
  if (match[2] === '=') return actual === wanted;
  return actual !== undefined;
}

/** Whether a compound selector matches the element this opening tag starts, attribute values honoured. */
function matches(compound: string, openTag: string): boolean {
  const el = elementOf(openTag);
  const groups = [...compound.matchAll(GROUP)].map((m) => splitTop(m[1] ?? '', ','));
  const negated = [...compound.matchAll(NOT)].map((m) => splitTop(m[1] ?? '', ','));
  const rest = compound.replace(GROUP, '').replace(NOT, '').replace(PSEUDO, '');
  const bare = rest.replace(/\[[^\]]*\]/g, '');
  const tag = /^([a-zA-Z][\w-]*|\*)/.exec(bare)?.[1]?.toLowerCase();
  const classes = [...bare.matchAll(/\.([\w-]+)/g)].map((m) => m[1] ?? '');
  const ids = [...bare.matchAll(/#([\w-]+)/g)].map((m) => m[1] ?? '');
  return (
    (tag === undefined || tag === '*' || tag === el.tag) &&
    classes.every((c) => el.classes.includes(c)) &&
    ids.every((id) => attrOf(openTag, 'id') === id) &&
    [...rest.matchAll(ATTR)].every((m) => attrHolds(openTag, m)) &&
    groups.every((g) => g.some((s) => matches(lastCompound(s), openTag))) &&
    negated.every((g) => !g.some((s) => matches(lastCompound(s), openTag)))
  );
}

function covering(openTag: string): Rule[] {
  return sheets.filter((rule) =>
    rule.selectors.some((s) => {
      const compound = lastCompound(s);
      return stateless(compound) && matches(compound, openTag);
    }),
  );
}

/** A length in pixels; 0 for a value that is not a length. */
function pxOf(value: string): number {
  const v = resolve(value, vars).trim().toLowerCase();
  const inMax = /^max\((.*)\)$/.exec(v)?.[1];
  if (inMax !== undefined) return Math.max(0, ...splitTop(inMax, ',').map(pxOf));
  const length = /^(\d*\.?\d+)(px|rem|em)$/.exec(v);
  if (length === null) return 0;
  return Number(length[1]) * (length[2] === 'px' ? 1 : 16);
}

function largest(from: Rule[], props: string[]): number | null {
  const sizes = declared(from, props).map(pxOf);
  return sizes.length === 0 ? null : Math.max(...sizes);
}

interface Control {
  tag: string;
  index: number;
  kind: string;
}

/** Every input, select and textarea in the markup; kind is the input's type, or the tag. */
function controlsIn(markup: string): Control[] {
  return [...markup.matchAll(/<(input|select|textarea)\b[^>]*>/g)]
    .map((m) => ({ tag: m[0], index: m.index ?? 0, kind: m[1] === 'input' ? (attrOf(m[0], 'type') ?? 'text') : (m[1] ?? '') }))
    .filter((c) => c.kind !== 'hidden');
}

function ownTarget(control: Control): boolean {
  const own = covering(control.tag);
  const height = largest(own, HEIGHTS) ?? 0;
  const width = largest(own, WIDTHS) ?? (['checkbox', 'radio'].includes(control.kind) ? 0 : Infinity);
  return height >= 24 && width >= 24;
}

/** The whole innermost label element around the control; the empty string when none encloses it. */
function enclosingLabel(markup: string, control: Control): string {
  const starts = [...markup.slice(0, control.index).matchAll(/<label\b/g)].map((m) => m.index ?? 0);
  const at = starts.toReversed().find((start) => start + elementAt(markup, start).length > control.index);
  return at === undefined ? '' : elementAt(markup, at);
}

function labelTarget(label: string): boolean {
  const own = covering(/^<label\b[^>]*>/.exec(label)?.[0] ?? '');
  const displays = declared(own, ['display']);
  const laidOut = displays.length > 0 && !['inline', 'contents', 'none'].includes(displays.at(-1) ?? 'inline');
  return label !== '' && laidOut && (largest(own, HEIGHTS) ?? 0) >= 24 && textOf(label).trim() !== '';
}

/** The controls that are under 24 by 24 and sit in no label of that size, each as "<kind> <name or id>". */
function underSized(markup: string, controls: Control[]): string[] {
  return controls
    .filter((c) => !ownTarget(c) && !labelTarget(enclosingLabel(markup, c)))
    .map((c) => `${c.kind} ${attrOf(c.tag, 'name') ?? attrOf(c.tag, 'id') ?? attrOf(c.tag, 'aria-label') ?? ''}`.trim());
}

describe('Settings targets', () => {
  const kinds: { kind: string }[] = [{ kind: 'checkbox' }, { kind: 'number' }, { kind: 'select' }];

  it.each(kinds)('gives each $kind on Settings a 24 by 24 pixel target or a label of that size', async ({ kind }) => {
    const markup = await shellScreen({ name: 'settings' });

    const controls = controlsIn(markup).filter((c) => c.kind === kind);
    expect({ found: controls.length > 0, under: underSized(markup, controls) }).toEqual({ found: true, under: [] });
  });

  it('gives every control on Settings a 24 by 24 pixel target or a label of that size', async () => {
    const markup = await shellScreen({ name: 'settings' });

    expect(underSized(markup, controlsIn(markup))).toEqual([]);
  });
});

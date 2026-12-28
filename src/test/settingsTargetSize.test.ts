import { afterEach, describe, expect, it, vi } from 'vitest';
import { removeTempDirs } from './jsonl';
import { textOf } from './liveFixtures';
import { shellScreen } from './shellScreens';
import { attrOf, declared, elementAt, elementWithValues, resolve, rootVars, rules, rulesCovering, sheetRules, splitTop, unconditional, type Rule } from './theme';

// Ticket #25, criterion 4 (WCAG 2.5.8): every input on the Settings screen is at least 24 by 24 pixels,
// or sits inside a label of that size. Its controls are switches and selects (spec ui-declutter-and-cache-actions
// Behaviour 65: the lead time is a select, no longer a number field). The suite has no layout, so sizes are read from the rules
// of styles.css and shell.css that cover each control (Ruling in the ledger): a declared height of at
// least 24px and, for a checkbox or radio, a declared width of at least 24px (a select
// with no declared width keeps its intrinsic width); or an enclosing label with a display other than
// inline, a declared height of at least 24px and text of its own. rem and em count 16px.

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

const sheets: Rule[] = [...rules, ...sheetRules('../ui/shell.css')];
const vars = rootVars(unconditional);

const HEIGHTS = ['height', 'min-height', 'block-size', 'min-block-size'];
const WIDTHS = ['width', 'min-width', 'inline-size', 'min-inline-size'];

/** The unconditional rules of both sheets whose stateless last compound covers the element this opening tag starts, attribute values honoured. */
function covering(openTag: string): Rule[] {
  return rulesCovering(elementWithValues(openTag), undefined, unconditional, sheets);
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
  const kinds: { kind: string }[] = [{ kind: 'checkbox' }, { kind: 'select' }];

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

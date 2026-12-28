import type { Break } from '../core/breaks';
import type { ReplayResult } from '../core/replay';
import { UNDER_LABEL } from '../ui/lib/timeAxis';
import { T0 } from './jsonl';
import { MIN } from './replayFixtures';
import { attrOf, bothSheets, compoundCovers, declared, elementAt, elementWithValues, openAncestors, resolve, rootVars, unconditional, type El } from './theme';

// Breaks and readers for the histogram of break lengths on the time axis (spec Behaviour 59). A mark is an element
// with data-tip, what ChartTips spreads onto each mark. Positions are shares of the chart's width, so they are read
// as the percentages the drawing is given.

/** A break of so many minutes that ended at 20:00 UTC, or that many minutes after it when `endsAfter`; a warm return that was not busy unless the patch says otherwise. */
export function brk(minutes: number, patch: Partial<Break> = {}, endsAfter = false): Break {
  return { end: T0 + 600 * MIN + (endsAfter ? minutes * MIN : 0), durationMs: minutes * MIN, busy: false, isColdReturn: false, tokens: 0, session: 'sess-1', ...patch };
}

/** The result with as many breaks as it counts, 1, 2, 3 ... minutes long, so that its counts and its breaks agree. */
export const withBreaks = (result: ReplayResult): ReplayResult => ({ ...result, breaks: Array.from({ length: result.counts.breaks }, (_, k) => brk(k + 1)) });

const OPEN_TAG = /<[a-zA-Z][\w-]*\b[^>]*>/g;

/** Where the outermost drawing that holds a mark starts: the legend's own shapes hold none. */
export function drawingStart(markup: string): number {
  const at = [...markup.matchAll(/<svg\b/g)].map((m) => m.index ?? 0).find((start) => elementAt(markup, start).includes('data-tip='));
  if (at === undefined) throw new Error('no drawing holds a mark');
  return at;
}

/** Where the outermost drawing that holds the time axis starts, known by the label of the axis's first slot. */
export function axisStart(markup: string): number {
  const at = [...markup.matchAll(/<svg\b/g)].map((m) => m.index ?? 0).find((start) => elementAt(markup, start).includes(UNDER_LABEL));
  if (at === undefined) throw new Error('no drawing holds the time axis');
  return at;
}

interface Placed {
  tag: string;
  /** The element with the ones around it, outermost first. */
  chain: El[];
}

/** Every element at or under the one that starts there. */
function placedAt(markup: string, start: number): Placed[] {
  return [...elementAt(markup, start).matchAll(OPEN_TAG)].map((m) => ({
    tag: m[0],
    chain: [...openAncestors(markup, start + (m.index ?? 0), elementWithValues), elementWithValues(m[0])],
  }));
}

/** Whether the selector reaches the last element of the chain, with no state such as a hover asked for. */
export function selects(selector: string, chain: El[]): boolean {
  if (/:(?:hover|focus|active|disabled)/.test(selector)) return false;
  const compounds = selector
    .replace(/\s*[>+~]\s*/g, ' ')
    .split(/\s+(?![^(]*\))/)
    .filter((compound) => compound !== '');
  const subject = chain.at(-1);
  const own = compounds.pop();
  if (subject === undefined || own === undefined || !compoundCovers(own, subject)) return false;
  let above = chain.slice(0, -1);
  for (const compound of compounds.reverse()) {
    const at = above.map((el) => compoundCovers(compound, el)).lastIndexOf(true);
    if (at < 0) return false;
    above = above.slice(0, at);
  }
  return true;
}

const vars = rootVars(unconditional);

/** Every fill the element that starts there and the ones in it are given: by attribute, by style and by rule, with the colours a name stands for. */
export function fillsAt(markup: string, start: number): string {
  return placedAt(markup, start)
    .flatMap(({ tag, chain }) => {
      const ruled = bothSheets.filter((rule) => unconditional(rule) && rule.selectors.some((selector) => selects(selector, chain)));
      const inStyle = [...(attrOf(tag, 'style') ?? '').matchAll(/(?:^|;)\s*(?:fill|background(?:-color)?)\s*:\s*([^;]+)/g)].map((m) => m[1] ?? '');
      return [attrOf(tag, 'fill') ?? '', ...inStyle, ...declared(ruled, ['fill', 'background', 'background-color'])];
    })
    .filter((fill) => fill !== '')
    .map((fill) => `${fill} ${resolve(fill, vars)}`)
    .join('\n')
    .toLowerCase();
}

/** The value of the property in the tag, as an attribute or in its style, when it is a share of the width. */
function share(tag: string, name: string): number | null {
  const found = new RegExp(`(?:\\s${name}="|[";\\s]${name}:\\s*)(-?[\\d.]+)%`).exec(tag);
  return found === null ? null : Number(found[1]);
}

/** How many elements of the time axis's drawing stand at the share of its width. */
export const standingAt = (markup: string, at: number): number =>
  placedAt(markup, axisStart(markup)).filter(({ tag }) => ['x', 'x1', 'cx', 'left'].some((name) => Math.abs((share(tag, name) ?? Number.NaN) - at) < 0.1)).length;

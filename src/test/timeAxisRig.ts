import type { Break } from '../core/breaks';
import type { ReplayResult } from '../core/replay';
import { UNDER_LABEL } from '../ui/lib/timeAxis';
import { MIN } from './replayFixtures';
import { attrOf, bothSheets, compoundCovers, declared, elementAt, elementWithValues, openAncestors, resolve, rootVars, unconditional, type El } from './theme';

// Breaks and readers for the histogram of break lengths on the time axis (spec Behaviour 59), and the reader of the
// spans the ranked bars draw. A mark is an element with data-tip, what ChartTips spreads onto each mark. Positions are shares of the chart's width, so they are read
// as the percentages the drawing is given.

/** A break of so many minutes; a warm return unless the patch says otherwise. */
export function brk(minutes: number, patch: Partial<Break> = {}): Break {
  return { durationMs: minutes * MIN, isColdReturn: false, ...patch };
}

/** The result with as many breaks as it counts, 1, 2, 3 ... minutes long, so that its counts and its breaks agree. */
export const withBreaks = (result: ReplayResult): ReplayResult => ({ ...result, breaks: Array.from({ length: result.counts.breaks }, (_, k) => brk(k + 1)) });

const OPEN_TAG = /<[a-zA-Z][\w-]*\b[^>]*>/g;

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

export interface Span {
  from: number;
  to: number;
}

/** A span with where its tag starts in the markup. */
interface PlacedSpan extends Span {
  at: number;
}

/** The horizontal spans the markup draws, longest first; one as wide as the chart is a track or a hit area, not a mark. */
export function spansIn(markup: string): PlacedSpan[] {
  const spans = [...markup.matchAll(OPEN_TAG)].flatMap((m): PlacedSpan[] => {
    const tag = m[0];
    const at = m.index ?? 0;
    const [x1, x2] = [share(tag, 'x1'), share(tag, 'x2')];
    if (x1 !== null && x2 !== null) return [{ from: Math.min(x1, x2), to: Math.max(x1, x2), at }];
    const [x, width] = [share(tag, 'x') ?? share(tag, 'left'), share(tag, 'width')];
    return x === null || width === null ? [] : [{ from: x, to: x + width, at }];
  });
  return spans.filter((s) => s.to > s.from && s.to - s.from < 99).sort((a, b) => b.to - b.from - (a.to - a.from));
}

/** How many elements of the time axis's drawing stand at the share of its width. */
export const standingAt = (markup: string, at: number): number =>
  placedAt(markup, axisStart(markup)).filter(({ tag }) => ['x', 'x1', 'cx', 'left'].some((name) => Math.abs((share(tag, name) ?? Number.NaN) - at) < 0.1)).length;

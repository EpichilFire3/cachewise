import type { Break } from '../core/breaks';
import type { PriceFile } from '../core/pricing';
import { buildCharts, type Charts, type MedianPrefix } from '../core/replayCharts';
import type { AxisDot, DotKind } from '../ui/components/TimeAxis';
import { T0 } from './jsonl';
import { MIN, PREFIX, PRICE, REPLAY_MODEL } from './replayFixtures';
import { said } from './statementText';
import { attrOf, bothSheets, compoundCovers, declared, elementAt, elementOf, elementWithValues, openAncestors, resolve, rootVars, unconditional, type El } from './theme';

// Breaks, dots and readers for the two charts on the shared time axis (ticket #72). A mark is an element with
// data-tip, what ChartTips spreads onto each mark. Positions are shares of the chart's width, so they are read as
// the percentages the drawing is given.

/** A break of so many minutes that ended at 20:00 UTC, or that many minutes after it when `endsAfter`; a warm return that was not busy unless the patch says otherwise. */
export function brk(minutes: number, patch: Partial<Break> = {}, endsAfter = false): Break {
  return { end: T0 + 600 * MIN + (endsAfter ? minutes * MIN : 0), durationMs: minutes * MIN, busy: false, isColdReturn: false, tokens: 0, session: 'sess-1', ...patch };
}

export const dot = (key: string, minutes: number, kind: DotKind = 'warm'): AxisDot => ({ key, minutes, kind, name: `${kind} qx`, facts: `facts ${key}` });

/** Charts at a read of half PRICE's: the pings are the cheapest from 1 hour to 108 minutes (replayChartCosts.test.ts). */
export function cheapReads(): { charts: Charts; median: MedianPrefix } {
  const prices: PriceFile = { [REPLAY_MODEL]: { ...PRICE, readMult: 0.05 } };
  const charts = buildCharts([], [{ prefix: PREFIX, model: REPLAY_MODEL }], prices);
  if (charts.median === null) throw new Error('the charts carry no median prefix');
  return { charts, median: charts.median };
}

const OPEN_TAG = /<[a-zA-Z][\w-]*\b[^>]*>/g;

/** Where each mark's opening tag starts. */
export const markStarts = (markup: string): number[] => [...markup.matchAll(OPEN_TAG)].filter((m) => /\sdata-tip="/.test(m[0])).map((m) => m.index ?? 0);

/** The panel whose text holds the heading, lower case. */
export function panelWith(markup: string, heading: string): string {
  const found = [...markup.matchAll(OPEN_TAG)]
    .filter((m) => elementOf(m[0]).classes.includes('panel'))
    .map((m) => elementAt(markup, m.index ?? 0))
    .find((panel) => said(panel).includes(heading));
  if (found === undefined) throw new Error(`no panel holds "${heading}"`);
  return found;
}

/** Where the outermost drawing that holds a mark starts: the legend's own shapes hold none. */
export function drawingStart(markup: string): number {
  const at = [...markup.matchAll(/<svg\b/g)].map((m) => m.index ?? 0).find((start) => elementAt(markup, start).includes('data-tip='));
  if (at === undefined) throw new Error('no drawing holds a mark');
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

const GEOMETRY = ['width', 'height', 'r', 'rx', 'ry', 'd', 'points', 'transform', 'href'];

/** The shapes drawn from there on, without their place, colour or class. */
export const shapesAt = (markup: string, start: number): string => placedAt(markup, start).map(({ tag, chain }) => [chain.at(-1)?.tag, ...GEOMETRY.map((name) => attrOf(tag, name) ?? '')].join(' ')).join('\n');

/** The value of the property in the tag, as an attribute or in its style, when it is a share of the width. */
function share(tag: string, name: string): number | null {
  const found = new RegExp(`(?:\\s${name}="|[";\\s]${name}:\\s*)(-?[\\d.]+)%`).exec(tag);
  return found === null ? null : Number(found[1]);
}

/** The horizontal span, in shares of the width, of the first element at or under the one that starts there that has one. */
export function spanAt(markup: string, start: number): { from: number; to: number } {
  for (const { tag } of placedAt(markup, start)) {
    const from = share(tag, 'x') ?? share(tag, 'left');
    const width = share(tag, 'width');
    if (from !== null && width !== null) return { from, to: from + width };
  }
  throw new Error('the mark has no span given in percent');
}

/** How many elements of the drawing stand at the share of its width. */
export const standingAt = (markup: string, at: number): number =>
  placedAt(markup, drawingStart(markup)).filter(({ tag }) => ['x', 'x1', 'cx', 'left'].some((name) => Math.abs((share(tag, name) ?? Number.NaN) - at) < 0.1)).length;

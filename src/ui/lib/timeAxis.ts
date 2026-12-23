// The time axis the zones and the outlast chart share: logarithmic from 1 minute to 8 hours, with a labelled slot at each end.
// Horizontal positions are shares of the chart's width, so the first render needs no measurement.

/** The share of the width each end slot takes. */
const SLOT = 9;
const FIRST_MIN = 1;
const LAST_MIN = 480;

export const AXIS_TICKS: { minutes: number; label: string }[] = [
  { minutes: 1, label: '1 min' },
  { minutes: 5, label: '5 min' },
  { minutes: 15, label: '15 min' },
  { minutes: 60, label: '1 h' },
  { minutes: 240, label: '4 h' },
];

export const UNDER_LABEL = 'under 1 min';
export const OVER_LABEL = 'over 8 h';
export const SLOTS = { under: { from: 0, to: SLOT }, over: { from: 100 - SLOT, to: 100 } } as const;

/** The share of the width at a length in minutes, 1 to 8 hours; a shorter length is at the slot's edge and a longer one at the other slot's. */
export function axisShare(minutes: number): number {
  const clamped = Math.min(LAST_MIN, Math.max(FIRST_MIN, minutes));
  return SLOT + ((100 - 2 * SLOT) * Math.log(clamped / FIRST_MIN)) / Math.log(LAST_MIN / FIRST_MIN);
}

/** Where a break's dot sits: at its length on the axis, or in the middle of the slot at the end it is beyond. */
export function breakShare(minutes: number): number {
  if (minutes < FIRST_MIN) return SLOT / 2;
  return minutes > LAST_MIN ? 100 - SLOT / 2 : axisShare(minutes);
}

/** The share of the width one dot keeps clear of the next in its row. The widest dot is the cold diamond, 9.6 px across, and the narrowest chart is about 300 px (a 390 px phone), so 3.5% keeps 10.5 px there. */
const CLEAR = 3.5;
export const DOT_PX = 8;
export const LEVEL_PX = 10;
export const MAX_LEVELS = 12;

interface Stack {
  /** The row of each dot, in the order the shares came in; 0 is the bottom. */
  levels: number[];
  /** Multiplies the dot and the spacing of rows: 1 up to 12 rows, then the share that keeps the chart as tall as 12. */
  scale: number;
}

/** Each dot at the lowest row where it clears the dots already there, so none covers another; past 12 rows the dots and the rows shrink together. */
export function stackDots(shares: number[]): Stack {
  const levels: number[] = shares.map(() => 0);
  const order = shares.map((_, i) => i).sort((a, b) => (shares[a] ?? 0) - (shares[b] ?? 0));
  // Scanning every row for each dot took 10 s for 300,000 breaks of 480 lengths (70,000 rows). Dots come in rising share, so a
  // row cleared once stays clear and rows clear in the order they were filled: they wait in that order until the dot coming in
  // clears them, and the lowest cleared row is taken first.
  const filled: { row: number; last: number }[] = [];
  let next = 0;
  const cleared = new MinHeap();
  let rows = 0;
  for (const i of order) {
    const x = shares[i] ?? 0;
    for (let f = filled[next]; f !== undefined && x - f.last >= CLEAR; f = filled[++next]) cleared.push(f.row);
    const level = cleared.pop() ?? rows++;
    filled.push({ row: level, last: x });
    levels[i] = level;
  }
  return { levels, scale: Math.min(1, MAX_LEVELS / Math.max(1, rows)) };
}

/** The smallest of the numbers pushed and not yet popped comes out first. */
class MinHeap {
  private readonly items: number[] = [];

  push(value: number): void {
    const items = this.items;
    let at = items.length;
    items.push(value);
    while (at > 0) {
      const parent = (at - 1) >> 1;
      const above = items[parent] ?? 0;
      if (above <= value) break;
      items[at] = above;
      at = parent;
    }
    items[at] = value;
  }

  pop(): number | undefined {
    const items = this.items;
    const top = items[0];
    const last = items.pop();
    if (top === undefined || last === undefined || items.length === 0) return top;
    let at = 0;
    for (;;) {
      const left = 2 * at + 1;
      if (left >= items.length) break;
      const right = left + 1;
      const child = right < items.length && (items[right] ?? 0) < (items[left] ?? 0) ? right : left;
      const below = items[child] ?? 0;
      if (below >= last) break;
      items[at] = below;
      at = child;
    }
    items[at] = last;
    return top;
  }
}

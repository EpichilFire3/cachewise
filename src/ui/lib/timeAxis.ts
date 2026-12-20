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
  const lastIn: number[] = [];
  const levels: number[] = shares.map(() => 0);
  const order = shares.map((_, i) => i).sort((a, b) => (shares[a] ?? 0) - (shares[b] ?? 0));
  for (const i of order) {
    const x = shares[i] ?? 0;
    let level = lastIn.findIndex((last) => x - last >= CLEAR);
    if (level < 0) level = lastIn.length;
    lastIn[level] = x;
    levels[i] = level;
  }
  return { levels, scale: Math.min(1, MAX_LEVELS / Math.max(1, lastIn.length)) };
}

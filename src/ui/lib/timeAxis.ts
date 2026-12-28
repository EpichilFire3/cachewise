// The time axis of the breaks histogram: logarithmic from 1 minute to 8 hours, with a labelled slot at each end.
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

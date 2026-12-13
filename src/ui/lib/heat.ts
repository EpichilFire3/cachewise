const STOPS = 4;

/** The colour at this warmth on the theme's heat ramp, blended between its two nearest stops: 1 is the warm end, 0 the cold end. */
export function heatColour(warmth: number): string {
  const at = Math.min(1, Math.max(0, warmth)) * STOPS;
  const lower = Math.min(STOPS - 1, Math.floor(at));
  return `color-mix(in srgb, var(--heat-${lower + 1}) ${Math.round((at - lower) * 100)}%, var(--heat-${lower}))`;
}

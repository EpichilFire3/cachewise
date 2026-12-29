import { splitTop, words } from './theme';

// Readers for motion declarations: whether a rule's declarations turn animation or a transition off.

/** A time of at most 0.01ms: motion that does not move. */
export function still(value: string): boolean {
  const time = /^([\d.]+)(ms|s)?$/.exec(value.trim());
  if (time === null) return false;
  return Number(time[1]) * (time[2] === 's' ? 1000 : 1) <= 0.01;
}

/** Whether the declarations turn the kind of motion (animation or transition) off. */
export function off(decls: [string, string][], kind: 'animation' | 'transition'): boolean {
  return decls.some(([prop, value]) => {
    const parts = words(value);
    if (prop === kind) return parts.includes('none') || parts.some(still);
    if (prop === `${kind}-name` || prop === `${kind}-property`) return parts.includes('none');
    if (prop === `${kind}-duration`) return splitTop(value, ',').every(still);
    return false;
  });
}

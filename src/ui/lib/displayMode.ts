import { useSyncExternalStore } from 'react';

type DisplayMode = 'regular' | 'accessible';

const KEY = 'cachewise.displayMode';
const listeners = new Set<() => void>();
// Null until a render or a subscription reads it, so each page load reads storage once.
let mode: DisplayMode | null = null;

/** Storage that is missing or refuses a read leaves Regular (Failure 29). */
function readStored(): DisplayMode {
  try {
    return localStorage.getItem(KEY) === 'accessible' ? 'accessible' : 'regular';
  } catch {
    return 'regular';
  }
}

/** Changes the mode for every screen at once and keeps it for the next visit; a refused write leaves it set for the open page (Failure 29). */
export function setDisplayMode(next: DisplayMode): void {
  mode = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    // The page keeps the mode it was just given; nothing is shown (Failure 29).
  }
  listeners.forEach((notify) => notify());
}

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
    if (listeners.size === 0) mode = null;
  };
}

const getSnapshot = (): DisplayMode => (mode ??= readStored());

/** The display mode: Regular, or Accessible, which prints every figure in full and every label and word that Regular leaves to a popover, an icon or a colour. */
export const useDisplayMode = (): DisplayMode => useSyncExternalStore(subscribe, getSnapshot, () => 'regular');

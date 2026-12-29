import { useSyncExternalStore } from 'react';
import { storedChoice } from './storedChoice';

type DisplayMode = 'regular' | 'accessible';

/** Storage that is missing or refuses a read leaves Regular (Failure 29). */
const choice = storedChoice<DisplayMode>('cachewise.displayMode', (stored) => (stored === 'accessible' ? 'accessible' : 'regular'));

/** Changes the mode for every screen at once and keeps it for the next visit (Failure 29). */
export const setDisplayMode: (next: DisplayMode) => void = choice.set;

/** The display mode: Regular, or Accessible, which prints every figure in full and every label and word that Regular leaves to a popover, an icon or a colour. */
export const useDisplayMode = (): DisplayMode => useSyncExternalStore(choice.subscribe, choice.get, () => 'regular');

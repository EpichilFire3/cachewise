import { useSyncExternalStore } from 'react';

/** The width at and below which styles.css draws "Sort by" in place of sortable headers. */
const QUERY = '(max-width: 40rem)';

function subscribe(onChange: () => void): () => void {
  const list = window.matchMedia(QUERY);
  list.addEventListener('change', onChange);
  return () => list.removeEventListener('change', onChange);
}

export const useIsNarrow = (): boolean => useSyncExternalStore(subscribe, () => window.matchMedia(QUERY).matches, () => false);

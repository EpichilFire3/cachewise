import { useSyncExternalStore } from 'react';
import { parseRoute, type Route } from './route';

function subscribe(onChange: () => void): () => void {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
}

/** The URL fragment, current after a link, the address bar, Back or Forward. */
export const useFragment = (): string => useSyncExternalStore(subscribe, () => window.location.hash, () => '');

/** The screen the URL fragment names. */
export const useRoute = (): Route => parseRoute(useFragment());

import { useSyncExternalStore } from 'react';
import { parseRoute, type Route } from './route';

function subscribe(onChange: () => void): () => void {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
}

/** The screen the URL fragment names, current after a link, the address bar, Back or Forward. */
export const useRoute = (): Route => parseRoute(useSyncExternalStore(subscribe, () => window.location.hash, () => ''));

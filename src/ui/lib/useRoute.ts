import { useSyncExternalStore } from 'react';
import { parseRoute, routeFragment, type Page, type Route } from './route';

function subscribe(onChange: () => void): () => void {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
}

/** The screen the URL fragment names, current after a link, the address bar, Back or Forward. */
export const useRoute = (): Route => parseRoute(useSyncExternalStore(subscribe, () => window.location.hash, () => ''));

/** One history entry, so Back returns to the screen before. */
export function navigate(page: Page): void {
  window.location.hash = routeFragment(page);
}

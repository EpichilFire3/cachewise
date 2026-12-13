import { sessionFragment } from '../../core/focus';

type Screen = 'live' | 'sessions' | 'replay' | 'settings' | 'how';

/** A screen the interface can be on and write a fragment for. */
export type Page = { name: Screen } | { name: 'session'; id: string };
export type Route = Page | { name: 'notFound' };

const FRAGMENTS: Record<Screen, string> = { live: '#/live', sessions: '#/sessions', replay: '#/replay', settings: '#/settings', how: '#/how' };
const TITLES: Record<Route['name'], string> = {
  live: 'Live',
  sessions: 'Sessions',
  session: 'Session detail',
  replay: 'Replay',
  settings: 'Settings',
  how: 'How it works',
  notFound: 'Not found',
};
const NOT_FOUND: Route = { name: 'notFound' };

/** Splits before decoding, so an encoded slash stays inside its id; a malformed escape is not a route. */
export function parseRoute(fragment: string): Route {
  const path = fragment.replace(/^#/, '');
  if (path === '' || path === '/') return { name: 'live' };
  const [, screen, id, ...rest] = path.split('/');
  if (!path.startsWith('/') || rest.length > 0) return NOT_FOUND;
  if (screen === 'sessions' && id !== undefined) {
    if (id === '') return NOT_FOUND;
    try {
      return { name: 'session', id: decodeURIComponent(id) };
    } catch {
      return NOT_FOUND;
    }
  }
  const match = (Object.keys(FRAGMENTS) as Screen[]).find((name) => name === screen);
  return match && id === undefined ? { name: match } : NOT_FOUND;
}

export const routeFragment = (page: Page): string => (page.name === 'session' ? sessionFragment(page.id) : FRAGMENTS[page.name]);

export const routeTitle = (route: Route): string => `${TITLES[route.name]} - cachewise`;

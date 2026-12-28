import { CONCEPT_TITLE, SCENE_IDS, type SceneId } from '../../core/concept';
import { sessionFragment } from '../../core/focus';

type Screen = 'home' | 'setup' | 'live' | 'continue' | 'sessions' | 'replay' | 'settings';

/** The Guide's sections in the order it lists them; a section's id is the last part of its fragment. */
export const GUIDE_SECTIONS = [
  { id: 'using', label: 'Using cachewise' },
  { id: 'first-visit', label: 'A first visit' },
  { id: 'live-card', label: 'Reading a Live card' },
  { id: 'ranges', label: 'Why some costs are ranges' },
  { id: 'hooks', label: 'Hooks and the status line' },
  { id: 'glossary', label: 'Glossary' },
  { id: 'how', label: 'How it works' },
] as const;
export type GuideSection = (typeof GUIDE_SECTIONS)[number]['id'];

/** The id of a section's title, which its jump link moves focus to. */
export const guideHeadingId = (section: GuideSection): string => `guide-${section}`;

/** The id of a request's row in the session page's Requests table, which a press on its mark in the turn strip moves focus to; the key is the mark's (core/turnStrip markKey). */
export const requestRowId = (key: string): string => `request-${key}`;

/** A screen the interface can be on and write a fragment for. */
export type Page = { name: Exclude<Screen, 'settings'> } | { name: 'settings'; section?: 'prices' } | { name: 'session'; id: string } | { name: 'guide'; section?: GuideSection } | { name: 'concept'; scene?: SceneId };
export type Route = Page | { name: 'notFound' };

const FRAGMENTS: Record<Screen, string> = { home: '#/', setup: '#/setup', live: '#/live', continue: '#/continue', sessions: '#/sessions', replay: '#/replay', settings: '#/settings' };
const TITLES: Record<Route['name'], string> = {
  home: 'Home',
  setup: 'Connect Claude Code',
  live: 'Live',
  continue: 'Continue',
  sessions: 'All sessions',
  session: 'Session detail',
  replay: 'What-if',
  settings: 'Settings',
  guide: 'Guide',
  concept: CONCEPT_TITLE,
  notFound: 'Not found',
};
const NOT_FOUND: Route = { name: 'notFound' };
/** The addresses of the story the six scenes replaced; each lands on the save scene. */
const FORMER_BEATS = ['working', 'walk-away', 'quicksave', 'hibernate', 'hours-pass', 'continue', 'restore', 'fork'];

/** Splits before decoding, so an encoded slash stays inside its id; a malformed escape is not a route. */
export function parseRoute(fragment: string): Route {
  const path = fragment.replace(/^#/, '');
  if (path === '' || path === '/') return { name: 'home' };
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
  if (screen === 'how' && id === undefined) return { name: 'guide' };
  if (screen === 'guide') {
    if (id === undefined) return { name: 'guide' };
    const section = GUIDE_SECTIONS.find((s) => s.id === id);
    return section ? { name: 'guide', section: section.id } : NOT_FOUND;
  }
  if (screen === 'settings' && id === 'prices') return { name: 'settings', section: 'prices' };
  if (screen === 'concept') {
    if (id === undefined) return { name: 'concept' };
    if (FORMER_BEATS.includes(id)) return { name: 'concept', scene: 'save' };
    const scene = SCENE_IDS.find((s) => s === id);
    return scene ? { name: 'concept', scene } : NOT_FOUND;
  }
  // Home's own fragment is the empty one, so `#/home` names nothing.
  const match = (Object.keys(FRAGMENTS) as Screen[]).find((name) => FRAGMENTS[name] === `#/${screen}`);
  return match && id === undefined ? { name: match } : NOT_FOUND;
}

export function routeFragment(page: Page): string {
  if (page.name === 'session') return sessionFragment(page.id);
  if (page.name === 'guide') return page.section ? `#/guide/${page.section}` : '#/guide';
  if (page.name === 'concept') return page.scene ? `#/concept/${page.scene}` : '#/concept';
  if (page.name === 'settings' && page.section) return `${FRAGMENTS.settings}/${page.section}`;
  return FRAGMENTS[page.name];
}

export const routeTitle = (route: Route): string => `${TITLES[route.name]} - cachewise`;

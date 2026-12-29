import { CONCEPT_TITLE, SCENE_IDS, type SceneId } from '../../core/concept';
import { sessionFragment } from '../../core/focus';

type Screen = 'home' | 'setup' | 'live' | 'continue' | 'sessions' | 'replay' | 'settings';

/** The Guide's sections in the order it lists them; a section's id is the last part of its fragment. */
export const GUIDE_SECTIONS = [
  { id: 'states', label: 'The three states' },
  { id: 'actions', label: 'What you can do' },
  { id: 'screens', label: 'Screens' },
  { id: 'glossary', label: 'Glossary' },
  { id: 'advanced', label: 'Advanced' },
] as const;
export type GuideSection = (typeof GUIDE_SECTIONS)[number]['id'];

/** The id of a section's title, which its jump link moves focus to. */
export const guideHeadingId = (section: GuideSection): string => `guide-${section}`;

/** The id of Home's "Warm or cold" title, which its address moves focus to. */
export const COMPARE_ID = 'warm-or-cold';

/** The id of Settings' prices title, which its address moves focus to. */
export const PRICES_ID = 'settings-prices';

/** The id of a request's row in the session page's Requests table, which a press on its mark in the turn strip moves focus to; the key is the mark's (core/turnStrip markKey). */
export const requestRowId = (key: string): string => `request-${key}`;

/** A screen the interface can be on and write a fragment for. */
export type Page = { name: Exclude<Screen, 'home' | 'settings'> } | { name: 'home'; section?: typeof COMPARE_ID } | { name: 'settings'; section?: 'prices' } | { name: 'session'; id: string } | { name: 'guide'; section?: GuideSection } | { name: 'concept'; scene?: SceneId };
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

/** The addresses of the Guide's former sections, each with where its content went. `how` was the explainer, which is Home's now. */
const FORMER_SECTIONS: Record<string, Page> = {
  using: { name: 'guide' },
  'first-visit': { name: 'guide', section: 'screens' },
  'live-card': { name: 'guide', section: 'states' },
  ranges: { name: 'settings', section: 'prices' },
  hooks: { name: 'setup' },
  how: { name: 'home', section: COMPARE_ID },
};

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
    if (Object.hasOwn(FORMER_SECTIONS, id)) return FORMER_SECTIONS[id]!;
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
  // The one address of Home's panel is the Guide section that held it.
  if (page.name === 'home' && page.section) return '#/guide/how';
  if (page.name === 'guide') return page.section ? `#/guide/${page.section}` : '#/guide';
  if (page.name === 'concept') return page.scene ? `#/concept/${page.scene}` : '#/concept';
  if (page.name === 'settings' && page.section) return `${FRAGMENTS.settings}/${page.section}`;
  return FRAGMENTS[page.name];
}

/** The screen an address is on: Continue's two tabs are one screen, and each session's page is its own. */
export function screenOf(route: Route): string {
  if (route.name === 'sessions') return 'continue';
  return route.name === 'session' ? `session/${route.id}` : route.name;
}

/** The id of the title of the section an address names; null: it names none. A concept scene is not a section. */
export function sectionIdOf(route: Route): string | null {
  if (route.name === 'home') return route.section ?? null;
  if (route.name === 'guide') return route.section ? guideHeadingId(route.section) : null;
  return route.name === 'settings' && route.section ? PRICES_ID : null;
}

export const routeTitle = (route: Route): string => `${TITLES[route.name]} - cachewise`;

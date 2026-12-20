import { useRef } from 'react';
import { useLive } from './api/live';
import { Column } from './components/Column';
import { Cue, CUE_OF_STATE } from './components/Cue';
import { DisplayModeSwitch } from './components/DisplayModeSwitch';
import { NameTip } from './components/SessionTips';
import { Concept } from './screens/Concept';
import { Continue } from './screens/Continue';
import { Guide } from './screens/Guide';
import { Home } from './screens/Home';
import { Live } from './screens/Live';
import { Replay } from './screens/Replay';
import { SessionDetail } from './screens/SessionDetail';
import { Sessions } from './screens/Sessions';
import { Settings } from './screens/Settings';
import { sessionName } from '../core/wording';
import { routeFragment, type Route } from './lib/route';
import { useDisplayMode } from './lib/displayMode';
import { navigate } from './lib/useRoute';

const LINKS = [
  { name: 'home', label: 'Home' },
  { name: 'live', label: 'Live' },
  { name: 'continue', label: 'Continue' },
  { name: 'replay', label: 'Replay' },
  { name: 'settings', label: 'Settings' },
  { name: 'guide', label: 'Guide' },
] as const;
const RAIL_LIVE_LIMIT = 8;
/** The screens that mark a rail link current beyond its own: Home's setup address, Continue's table and a session's page. */
const SCREENS_OF: Partial<Record<(typeof LINKS)[number]['name'], readonly Route['name'][]>> = { home: ['home', 'setup'], continue: ['continue', 'sessions', 'session'] };

/** Reads the live state the Live screen reads; with none yet, or none readable (a failed refetch keeps the last data), the group is absent and says nothing of it. */
function LiveNow() {
  const { data, isError } = useLive();
  const cards = isError ? [] : (data?.cards.slice(0, RAIL_LIVE_LIMIT) ?? []);
  if (cards.length === 0) return null;

  return (
    <section className="shell-live" aria-labelledby="shell-live-heading">
      <p id="shell-live-heading" className="shell-live-title">
        Live now
      </p>
      <ul>
        {cards.map((card) => (
          <li key={card.sessionId}>
            <a href={routeFragment({ name: 'session', id: card.sessionId })}>
              <Cue kind={CUE_OF_STATE[card.state]} /> {sessionName(card)}
            </a>
            <NameTip session={card} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Says on every screen that the figures are made up; absent on real logs and until the live state has loaded. */
function DemoLabel() {
  const { data, isError } = useLive();
  return data?.demo && !isError ? <p className="shell-demo">Demo data</p> : null;
}

function Screen({ route }: { route: Route }) {
  switch (route.name) {
    case 'home':
      return <Home />;
    case 'setup':
      return <Home isSetup />;
    case 'live':
      return <Live />;
    case 'continue':
      return <Continue />;
    case 'sessions':
      return <Sessions onOpen={(id) => navigate({ name: 'session', id })} />;
    case 'session':
      return <SessionDetail key={route.id} id={route.id} />;
    case 'replay':
      return <Replay />;
    case 'settings':
      return <Settings />;
    case 'guide':
      return <Guide section={route.section} />;
    case 'concept':
      // Keyed by the address, so a new address stands on its own beat, paused, and leaving the screen ends a play.
      return <Concept key={routeFragment(route)} beat={route.beat} />;
    case 'notFound':
      return (
        <Column title="Not found">
          <section className="panel">
            <p className="empty">
              No such page. <a href={routeFragment({ name: 'home' })}>Go to Home</a>
            </p>
          </section>
        </Column>
      );
  }
}

/** The frame of the interface, drawn from a route value alone so it renders with no browser. */
export function Shell({ route }: { route: Route }) {
  const main = useRef<HTMLElement>(null);
  const mode = useDisplayMode();

  return (
    <div className="shell" data-mode={mode}>
      {/* The address bar holds the route, so a #main link would change the screen; the click moves focus instead. */}
      <a
        className="skip-link"
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          main.current?.focus();
        }}
      >
        Skip to main content
      </a>
      <header className="shell-nav">
        <strong>cachewise</strong>
        <DemoLabel />
        <nav aria-label="Screens">
          {LINKS.map(({ name, label }) => (
            <a key={name} href={routeFragment({ name })} aria-current={(SCREENS_OF[name] ?? [name]).includes(route.name) ? 'page' : undefined}>
              {label}
            </a>
          ))}
        </nav>
        <LiveNow />
        <div className="shell-foot">
          <DisplayModeSwitch />
        </div>
      </header>
      <main id="main" className="shell-main" tabIndex={-1} ref={main}>
        <Screen route={route} />
      </main>
    </div>
  );
}

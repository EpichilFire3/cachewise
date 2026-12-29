import { useEffect, useRef } from 'react';
import { useLive } from './api/live';
import { Column } from './components/Column';
import { Cue, CUE_OF_STATE } from './components/Cue';
import { Icon } from './components/Icon';
import { Concept } from './screens/Concept';
import { ContinueScreen } from './screens/ContinueScreen';
import { Guide } from './screens/Guide';
import { Home } from './screens/Home';
import { Live } from './screens/Live';
import { Replay } from './screens/Replay';
import { SessionDetail } from './screens/SessionDetail';
import { Settings } from './screens/Settings';
import { Setup } from './screens/Setup';
import { isColdAt, type LiveCard } from '../core/live';
import { formatCountdown, sessionName } from '../core/wording';
import { routeFragment, type Route } from './lib/route';
import { useDisplayMode } from './lib/displayMode';
import { useNow } from './lib/useNow';

const LINKS = [
  { name: 'home', label: 'Home', icon: 'house' },
  { name: 'guide', label: 'Guide', icon: 'book-open' },
  { name: 'live', label: 'Live', icon: 'radio' },
  { name: 'continue', label: 'Continue', icon: 'rotate-ccw' },
  { name: 'replay', label: 'What-if', icon: 'split' },
  { name: 'concept', label: 'Reimagined agents', icon: 'lightbulb' },
  { name: 'settings', label: 'Settings', icon: 'settings' },
] as const;
const RAIL_LIVE_LIMIT = 8;
/** The screens that mark a rail link current beyond its own: Continue's two tabs and a session's page. Setup marks none. */
const SCREENS_OF: Partial<Record<(typeof LINKS)[number]['name'], readonly Route['name'][]>> = { continue: ['continue', 'sessions', 'session'] };

/** Reads the live state the Live screen reads; with none yet, or none readable (a failed refetch keeps the last data), the group is absent and says nothing of it. */
function LiveNow() {
  const { data, isError } = useLive();
  const now = useNow();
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
            <RailEntry card={card} now={now} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function RailEntry({ card, now }: { card: LiveCard; now: number }) {
  const state = isColdAt(card, now) ? 'cold' : card.state;
  return (
    <a href={routeFragment({ name: 'live' })}>
      <Cue kind={CUE_OF_STATE[state]} /> <span className="shell-name">{sessionName(card)}</span>
      {state === 'waiting' && <span className="shell-countdown"> {formatCountdown(card.expiresAt - now)}</span>}
    </a>
  );
}

/** Says on every screen that the figures are made up; absent on real logs and until the live state has loaded. */
function DemoLabel() {
  const { data, isError } = useLive();
  if (!data?.demo || isError) return null;
  return (
    <p className="shell-demo">
      <Icon name="flask-conical" /> Demo data
    </p>
  );
}

function Screen({ route }: { route: Route }) {
  switch (route.name) {
    case 'home':
      return <Home section={route.section} />;
    case 'setup':
      return <Setup />;
    case 'live':
      return <Live />;
    case 'continue':
    case 'sessions':
      return <ContinueScreen tab={route.name} />;
    case 'session':
      return <SessionDetail key={route.id} id={route.id} />;
    case 'replay':
      return <Replay />;
    case 'settings':
      return <Settings section={route.section} />;
    case 'guide':
      return <Guide section={route.section} />;
    case 'concept':
      // Not keyed by the address: picking a scene writes it, and a fresh mount would drop the focus from the button pressed.
      return <Concept scene={route.scene} />;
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
  const rail = useRef<HTMLElement>(null);
  const current = useRef<HTMLAnchorElement>(null);

  // Narrow, the rail scrolls sideways, and only it moves: scrollIntoView would move the page too.
  useEffect(() => {
    const item = current.current?.getBoundingClientRect();
    const nav = rail.current;
    if (!item || !nav) return;
    const box = nav.getBoundingClientRect();
    nav.scrollLeft += Math.min(0, item.left - box.left) + Math.max(0, item.right - box.right);
  }, [route.name]);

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
        <nav aria-label="Screens" ref={rail}>
          {LINKS.map(({ name, label, icon }) => {
            const isCurrent = (SCREENS_OF[name] ?? [name]).includes(route.name);
            return (
              <a key={name} ref={isCurrent ? current : undefined} href={routeFragment({ name })} aria-current={isCurrent ? 'page' : undefined}>
                <Icon name={icon} />
                {label}
              </a>
            );
          })}
        </nav>
        <LiveNow />
      </header>
      <main id="main" className="shell-main" tabIndex={-1} ref={main}>
        <Screen route={route} />
      </main>
    </div>
  );
}

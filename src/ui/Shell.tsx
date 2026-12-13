import { useLive } from './api/live';
import { HowItWorks } from './screens/HowItWorks';
import { Live } from './screens/Live';
import { Replay } from './screens/Replay';
import { SessionDetail } from './screens/SessionDetail';
import { Sessions } from './screens/Sessions';
import { Settings } from './screens/Settings';
import { forkTip } from './lib/format';
import { sessionName } from '../core/wording';
import { routeFragment, type Route } from './lib/route';
import { navigate } from './lib/useRoute';

const LINKS = [
  { name: 'live', label: 'Live' },
  { name: 'sessions', label: 'Sessions' },
  { name: 'replay', label: 'Replay' },
  { name: 'settings', label: 'Settings' },
  { name: 'how', label: 'How it works' },
] as const;
const RAIL_LIVE_LIMIT = 8;

/** Reads the live state the Live screen reads; with none yet, or none readable (a failed refetch keeps the last data), the group is absent and says nothing of it. */
function LiveNow() {
  const { data, isError } = useLive();
  const cards = isError ? [] : (data?.cards.slice(0, RAIL_LIVE_LIMIT) ?? []);
  if (cards.length === 0) return null;

  return (
    <section className="shell-live" aria-labelledby="shell-live-heading">
      <h2 id="shell-live-heading">Live now</h2>
      <ul>
        {cards.map((card) => (
          <li key={card.sessionId}>
            <a href={routeFragment({ name: 'session', id: card.sessionId })} title={`session ${card.sessionId}${forkTip(card.forkedFrom)}`}>
              <span className={`shell-dot shell-dot-${card.state}`} role="img" aria-label={card.state} /> {sessionName(card)}
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Screen({ route }: { route: Route }) {
  switch (route.name) {
    case 'live':
      return <Live />;
    case 'sessions':
      return <Sessions onOpen={(id) => navigate({ name: 'session', id })} />;
    case 'session':
      return <SessionDetail key={route.id} id={route.id} onBack={() => navigate({ name: 'sessions' })} />;
    case 'replay':
      return <Replay />;
    case 'settings':
      return <Settings />;
    case 'how':
      return <HowItWorks />;
    case 'notFound':
      return (
        <p className="empty">
          No such page. <a href={routeFragment({ name: 'live' })}>Go to Live</a>
        </p>
      );
  }
}

/** The frame of the interface, drawn from a route value alone so it renders with no browser. */
export function Shell({ route }: { route: Route }) {
  return (
    <div className="shell">
      <header className="shell-nav">
        <strong>cachewise</strong>
        <nav aria-label="Screens">
          {LINKS.map(({ name, label }) => (
            <a key={name} href={routeFragment({ name })} aria-current={route.name === name || (name === 'sessions' && route.name === 'session') ? 'page' : undefined}>
              {label}
            </a>
          ))}
        </nav>
        <LiveNow />
      </header>
      <main className="shell-main">
        <Screen route={route} />
      </main>
    </div>
  );
}

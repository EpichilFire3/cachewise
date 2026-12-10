import { useState } from 'react';
import { SessionDetail } from './screens/SessionDetail';
import { Replay } from './screens/Replay';
import { Sessions } from './screens/Sessions';
import { Settings } from './screens/Settings';

type Screen = { name: 'sessions' } | { name: 'session'; id: string } | { name: 'replay' } | { name: 'settings' };

export function App() {
  const [screen, setScreen] = useState<Screen>({ name: 'sessions' });

  return (
    <>
      <header className="bar">
        <strong>cachewise</strong>
        <nav aria-label="Screens">
          <button type="button" onClick={() => setScreen({ name: 'sessions' })} aria-current={screen.name === 'sessions' || screen.name === 'session'}>
            Sessions
          </button>
          <button type="button" onClick={() => setScreen({ name: 'replay' })} aria-current={screen.name === 'replay'}>
            Replay
          </button>
          <button type="button" onClick={() => setScreen({ name: 'settings' })} aria-current={screen.name === 'settings'}>
            Settings
          </button>
        </nav>
      </header>
      <main>
        {screen.name === 'sessions' && <Sessions onOpen={(id) => setScreen({ name: 'session', id })} />}
        {screen.name === 'session' && <SessionDetail key={screen.id} id={screen.id} onBack={() => setScreen({ name: 'sessions' })} />}
        {screen.name === 'replay' && <Replay />}
        {screen.name === 'settings' && <Settings />}
      </main>
    </>
  );
}

import { useState } from 'react';
import { SessionDetail } from './screens/SessionDetail';
import { Sessions } from './screens/Sessions';
import { Settings } from './screens/Settings';

type Screen = { name: 'sessions' } | { name: 'session'; id: string } | { name: 'settings' };

export function App() {
  const [screen, setScreen] = useState<Screen>({ name: 'sessions' });

  return (
    <>
      <header className="bar">
        <strong>cachewise</strong>
        <nav aria-label="Screens">
          <button type="button" onClick={() => setScreen({ name: 'sessions' })} aria-current={screen.name !== 'settings'}>
            Sessions
          </button>
          <button type="button" onClick={() => setScreen({ name: 'settings' })} aria-current={screen.name === 'settings'}>
            Settings
          </button>
        </nav>
      </header>
      <main>
        {screen.name === 'sessions' && <Sessions onOpen={(id) => setScreen({ name: 'session', id })} />}
        {screen.name === 'session' && <SessionDetail key={screen.id} id={screen.id} onBack={() => setScreen({ name: 'sessions' })} />}
        {screen.name === 'settings' && <Settings />}
      </main>
    </>
  );
}

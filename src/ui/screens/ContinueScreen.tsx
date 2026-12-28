import { useId } from 'react';
import { Column } from '../components/Column';
import { Tabs } from '../components/Tabs';
import { routeFragment } from '../lib/route';
import { Continue } from './Continue';
import { Sessions } from './Sessions';

const TABS = [
  { id: 'continue', label: 'Pick up' },
  { id: 'sessions', label: 'All sessions' },
] as const;

/** Continue and its two tabs, each with its own address; one component for both, so the tab list stays on the page and keeps the focus. */
export function ContinueScreen({ tab }: { tab: (typeof TABS)[number]['id'] }) {
  const panel = useId();
  return (
    <Column title="Continue">
      <Tabs
        label="Past sessions"
        tabs={TABS}
        selected={tab}
        onSelect={(name) => {
          window.location.hash = routeFragment({ name });
        }}
        panelId={panel}
      />
      <div id={panel} role="tabpanel" className="tab-panel">
        {tab === 'continue' ? <Continue /> : <Sessions />}
      </div>
    </Column>
  );
}

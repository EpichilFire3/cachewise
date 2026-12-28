import { setDisplayMode, useDisplayMode } from '../lib/displayMode';

/** The one switch of the display mode, kept per browser and applied to every screen at once (Behaviour 15). */
export function DisplayModeSwitch() {
  const isAccessible = useDisplayMode() === 'accessible';
  return (
    <label className="mode-switch">
      <input type="checkbox" role="switch" checked={isAccessible} onChange={(e) => setDisplayMode(e.currentTarget.checked ? 'accessible' : 'regular')} /> Accessible mode
    </label>
  );
}

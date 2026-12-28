import { useId } from 'react';
import { setDisplayMode, useDisplayMode } from '../lib/displayMode';
import { SettingRow } from './SettingRow';

/** The one switch of the display mode, kept per browser and applied to every screen at once (Behaviour 15). */
export function DisplayModeSwitch() {
  const isAccessible = useDisplayMode() === 'accessible';
  const id = useId();
  return (
    <SettingRow label="Accessible mode" htmlFor={id} help="Show every detail as text and turn off animation.">
      <input id={id} type="checkbox" role="switch" checked={isAccessible} onChange={(e) => setDisplayMode(e.currentTarget.checked ? 'accessible' : 'regular')} />
    </SettingRow>
  );
}

import { useState } from 'react';
import { isMinutes, MAX_MINUTES } from '../../core/live';
import { useLive, useUpdateLiveSettings } from '../api/live';
import { askPermission, currentPermission } from '../lib/notify';

export function LiveSettings() {
  const { data, isPending, error } = useLive();
  const update = useUpdateLiveSettings();
  const [permission, setPermission] = useState(currentPermission);

  if (isPending) return <p role="status">Loading live settings...</p>;
  if (error) return <p role="alert">Could not load live settings: {error.message}</p>;
  const { settings } = data;
  const isRefused = permission === 'denied' || permission === 'unsupported';

  // The first time the hook is switched on is when the browser is asked.
  async function setNotify(on: boolean) {
    if (on && permission === 'default') setPermission(await askPermission());
    update.mutate({ notifyOn: on });
  }

  return (
    <>
      <h2>Live</h2>
      <p>File watching is always on. The settings below are kept by the server and apply to every open tab.</p>
      <p>
        <label>
          <input type="checkbox" checked={settings.hookRoute} onChange={(e) => update.mutate({ hookRoute: e.target.checked })} /> Claude Code hook route: a
          hook event makes the watcher read early
        </label>
      </p>
      <p>
        <label>
          <input type="checkbox" checked={settings.notifyOn} onChange={(e) => void setNotify(e.target.checked)} /> Notify hook: when the agent stops, after{' '}
        </label>
        <input
          key={settings.notifyMinutes}
          type="number"
          min={1}
          max={MAX_MINUTES}
          aria-label="Notify after minutes"
          defaultValue={settings.notifyMinutes}
          onChange={(e) => {
            const minutes = e.target.valueAsNumber;
            if (isMinutes(minutes) && minutes !== settings.notifyMinutes) update.mutate({ notifyMinutes: minutes });
          }}
        />{' '}
        minutes idle, notify with the wake cost
      </p>
      {isRefused && (
        <p className="warn" role="status">
          Notification permission was refused{permission === 'unsupported' ? ' or is unsupported by this browser' : ''}: the notify hook is unable to notify.
          Allow notifications for this page in the browser to use it.
        </p>
      )}
      {update.error && <p role="alert">Could not save the setting: {update.error.message}</p>}
      <h3>Hook snippet</h3>
      <p>
        Paste this into Claude Code's settings to make the hook route work. cachewise never writes it there. The command gives up after a second and always
        exits 0, so a stopped server never blocks Claude Code.
      </p>
      <pre>{data.hookSnippet}</pre>
    </>
  );
}

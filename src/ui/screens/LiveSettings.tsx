import { useState } from 'react';
import { isMinutes, MAX_MINUTES } from '../../core/hook';
import { CHANNELS } from '../../core/live';
import { useSettings } from '../api/history';
import { useLive, useUpdateLiveSettings, useWindowsStatus } from '../api/live';
import { askPermission, currentPermission } from '../lib/notify';
import { HookLine } from './HookReplay';

export function LiveSettings() {
  const { data, isPending, error } = useLive();
  const update = useUpdateLiveSettings();
  const hook = useSettings().data?.hook;
  const { data: windows, isPending: isWindowsPending, error: windowsError } = useWindowsStatus();
  const [permission, setPermission] = useState(currentPermission);

  if (isPending) return <p role="status">Loading live settings...</p>;
  if (error) return <p role="alert">Could not load live settings: {error.message}</p>;
  const { settings } = data;
  const isRefused = permission === 'denied' || permission === 'unsupported';
  // Windows takes over from a refused browser, so the hook is unable to notify only once Windows is known not to be available (Failure 32).
  const isUnable = isRefused && windows !== undefined && !windows.available;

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
          <input type="checkbox" checked={settings.notifyOn} onChange={(e) => void setNotify(e.target.checked)} /> Notify hook:
        </label>{' '}
        <input
          key={settings.notifyBeforeMinutes}
          type="number"
          min={1}
          max={MAX_MINUTES}
          aria-label="Notify minutes before cold"
          defaultValue={settings.notifyBeforeMinutes}
          onChange={(e) => {
            const minutes = e.target.valueAsNumber;
            if (isMinutes(minutes) && minutes !== settings.notifyBeforeMinutes) update.mutate({ notifyBeforeMinutes: minutes });
          }}
        />{' '}
        minutes before the cache goes cold, notify with the wake cost
      </p>
      {hook && <HookLine hook={hook} />}
      <p>
        <label>
          Notify channel:{' '}
          <select
            value={settings.notifyChannel}
            onChange={(e) => {
              const channel = CHANNELS.find((c) => c === e.target.value);
              if (channel) update.mutate({ notifyChannel: channel });
            }}
          >
            <option value="browser">Browser</option>
            <option value="windows">Windows</option>
          </select>
        </label>{' '}
        A fired notify goes to this channel, and to the other one when this one cannot deliver.
      </p>
      {windows && !windows.available && (
        <p className="warn" role="status">
          Windows notifications are not available on this machine (Windows PowerShell cannot be reached){settings.notifyChannel === 'windows' ? ': the browser is used instead' : ''}.
        </p>
      )}
      {windows?.available && (windows.hasEntry || windows.hasIcon) && (
        <>
          <p>
            For its Windows notifications cachewise has written the registry entry <code>{windows.entry}</code> and the icon file <code>{windows.iconPath}</code>.
            The next Windows notification registers whichever is missing again. To remove both, run this in Windows PowerShell:
          </p>
          <pre>{windows.removeCommand}</pre>
        </>
      )}
      {windows?.available && !windows.hasEntry && !windows.hasIcon && <p>Nothing has been written for Windows notifications yet.</p>}
      {windowsError && <p role="alert">Could not check Windows notifications: {windowsError.message}</p>}
      {isRefused && (isUnable || isWindowsPending || windowsError) && (
        <p className="warn" role="status">
          Notification permission was refused{permission === 'unsupported' ? ' or is unsupported by this browser' : ''}:{' '}
          {isUnable
            ? 'the notify hook is unable to notify. Allow notifications for this page in the browser to use it.'
            : 'whether Windows notifications can take over is not known yet.'}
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

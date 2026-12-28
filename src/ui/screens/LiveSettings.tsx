import { useId, useState } from 'react';
import { REPLAY_MINUTES } from '../../core/hook';
import { CHANNELS } from '../../core/live';
import { useSettings } from '../api/history';
import { useLive, useUpdateLiveSettings, useWindowsStatus } from '../api/live';
import { ConnectionChip } from '../components/ConnectionChip';
import { Count } from '../components/Figure';
import { Icon } from '../components/Icon';
import { SettingRow } from '../components/SettingRow';
import { formatMinutes } from '../lib/format';
import { askPermission, currentPermission } from '../lib/notify';
import { routeFragment } from '../lib/route';
import { HookLine } from './HookReplay';

/** The Notifications and Connection sections of Settings, which follow the live state. */
export function LiveSettings() {
  const { data, isPending, error } = useLive();
  const update = useUpdateLiveSettings();
  const hook = useSettings().data?.hook;
  const { data: windows, isPending: isWindowsPending, error: windowsError } = useWindowsStatus();
  const [permission, setPermission] = useState(currentPermission);
  const id = useId();
  const heading = <h2>Notifications</h2>;

  if (isPending) return <section className="panel">{heading}<p role="status">Loading live settings...</p></section>;
  if (error) return <section className="panel">{heading}<p role="alert">Could not load live settings: {error.message}</p></section>;
  const { settings, receipts, demo } = data;
  const isRefused = permission === 'denied' || permission === 'unsupported';
  // Windows takes over from a refused browser, so the hook is unable to notify only once Windows is known not to be available (Failure 32).
  const isUnable = isRefused && windows !== undefined && !windows.available;
  const minutes = settings.notifyBeforeMinutes;
  // A stored lead time that is not in the list is shown as its own option.
  const leadTimes = [...new Set([...REPLAY_MINUTES, minutes])].sort((a, b) => a - b);

  // The first time the warning is switched on is when the browser is asked.
  async function setNotify(on: boolean) {
    if (on && permission === 'default') setPermission(await askPermission());
    update.mutate({ notifyOn: on });
  }

  return (
    <>
      <section className="panel">
        {heading}
        {demo && <p>Sample data: these settings are locked.</p>}
        <SettingRow label="Warn me before the cache goes cold" htmlFor={`${id}-warn`}>
          <input id={`${id}-warn`} type="checkbox" role="switch" checked={settings.notifyOn} disabled={demo} onChange={(e) => void setNotify(e.target.checked)} />
        </SettingRow>
        <SettingRow label="Lead time" htmlFor={`${id}-lead`} help={hook && <HookLine hook={hook} />}>
          <select id={`${id}-lead`} value={minutes} disabled={demo} onChange={(e) => update.mutate({ notifyBeforeMinutes: Number(e.target.value) })}>
            {leadTimes.map((m) => (
              <option key={m} value={m}>
                {formatMinutes(m)}
              </option>
            ))}
          </select>
        </SettingRow>
        <SettingRow label="Channel" htmlFor={windows?.available ? `${id}-channel` : undefined}>
          {windows?.available ? (
            <select
              id={`${id}-channel`}
              value={settings.notifyChannel}
              disabled={demo}
              onChange={(e) => {
                const channel = CHANNELS.find((c) => c === e.target.value);
                if (channel) update.mutate({ notifyChannel: channel });
              }}
            >
              <option value="browser">Browser</option>
              <option value="windows">Windows</option>
            </select>
          ) : (
            'Browser'
          )}
        </SettingRow>
        {windows && !windows.available && settings.notifyChannel === 'windows' && (
          <p className="warn" role="status">
            <Icon name="triangle-alert" /> Windows notifications are not available on this machine (Windows PowerShell cannot be reached): the browser is used instead.
          </p>
        )}
        <SettingRow label="Instant updates" htmlFor={`${id}-hook`} help="Uses the Claude Code hook.">
          <input id={`${id}-hook`} type="checkbox" role="switch" checked={settings.hookRoute} disabled={demo} onChange={(e) => update.mutate({ hookRoute: e.target.checked })} />
        </SettingRow>
        <SettingRow
          label="Alert on unexpected re-reads"
          htmlFor={`${id}-alerts`}
          help={
            <>
              When <Count n={20_000} /> or more are re-read for a reason other than time.
            </>
          }
        >
          <input id={`${id}-alerts`} type="checkbox" role="switch" checked={settings.rewriteAlerts} disabled={demo} onChange={(e) => update.mutate({ rewriteAlerts: e.target.checked })} />
        </SettingRow>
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
      </section>
      <section className="panel">
        <h2>Connection</h2>
        {[
          { label: 'Status line', at: receipts.firstStatusLineAt },
          { label: 'Hook', at: receipts.firstHookAt },
        ].map(({ label, at }) => (
          <SettingRow key={label} label={label}>
            <ConnectionChip demo={demo} at={at} />
            <a href={routeFragment({ name: 'setup' })}>Set up</a>
          </SettingRow>
        ))}
      </section>
    </>
  );
}

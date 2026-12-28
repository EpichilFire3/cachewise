import { useRef, useState } from 'react';
import { isMinutes, MAX_MINUTES } from '../../core/hook';
import { CHANNELS } from '../../core/live';
import { receiptLine, type Receipt } from '../../core/statusLine';
import { causeName, formatHourMinute } from '../../core/wording';
import { useSettings } from '../api/history';
import { Count } from '../components/Figure';
import { useLive, useUpdateLiveSettings, useWindowsStatus } from '../api/live';
import { CodeBlock, SETTINGS_PATH, SETTINGS_PATH_WINDOWS } from '../components/CodeBlock';
import { askPermission, currentPermission } from '../lib/notify';
import { routeFragment } from '../lib/route';
import { HookLine } from './HookReplay';

/** Long enough for the second digit of 15 to follow the first, so that 1 is not saved on the way. */
const TYPING_PAUSE_MS = 800;

interface MinutesFieldProps {
  saved: number;
  save: (minutes: number) => Promise<unknown>;
}

/** Shows what is being typed, otherwise the saved minutes; saves when the typing pauses or the field is left. */
function MinutesField({ saved, save }: MinutesFieldProps) {
  const [draft, setDraft] = useState<string | null>(null);
  // Not cleared when the screen closes: a number typed just before that is still saved.
  const pause = useRef<ReturnType<typeof setTimeout>>(undefined);

  function commit(text: string) {
    clearTimeout(pause.current);
    pause.current = undefined;
    const minutes = Number(text);
    if (!isMinutes(minutes)) return;
    // More may have been typed while the save was on its way; only the text it saved gives way to the saved minutes.
    const settle = () => setDraft((current) => (current === text ? null : current));
    save(minutes).then(settle, settle);
  }

  function leave() {
    if (draft === null) return;
    if (!isMinutes(Number(draft))) setDraft(null);
    else if (pause.current !== undefined) commit(draft);
  }

  return (
    <input
      type="number"
      min={1}
      max={MAX_MINUTES}
      aria-label="Notify minutes before cold"
      value={draft ?? saved}
      onChange={(e) => {
        const text = e.target.value;
        setDraft(text);
        clearTimeout(pause.current);
        pause.current = setTimeout(() => commit(text), TYPING_PAUSE_MS);
      }}
      onBlur={leave}
    />
  );
}

/** The reason a switch cannot be changed in the demo, which holds the hook route and every notification off. */
const OffInDemo = () => <> (off in demo mode)</>;

/** The line for the last post of one route; with none it says what that means and links to the Guide's hook section. */
function ReceiptLine({ kind, receipt, startedAt }: { kind: 'hook' | 'statusLine'; receipt: Receipt<string> | null; startedAt: number }) {
  if (receipt) return <p>{receiptLine(kind, receipt)}</p>;
  const [none, one] = kind === 'hook' ? ['No hook is set up, or none has fired', 'one'] : ['No status line is set up, or none has reported', 'it'];
  return (
    <p>
      {none} since cachewise started at {formatHourMinute(startedAt)}. <a href={routeFragment({ name: 'guide', section: 'hooks' })}>The Guide</a> shows how to set {one} up.
    </p>
  );
}

export function LiveSettings() {
  const { data, isPending, error } = useLive();
  const update = useUpdateLiveSettings();
  const serverSettings = useSettings().data;
  const hook = serverSettings?.hook;
  const { data: windows, isPending: isWindowsPending, error: windowsError } = useWindowsStatus();
  const [permission, setPermission] = useState(currentPermission);

  if (isPending) return <section className="panel"><p role="status">Loading live settings...</p></section>;
  if (error) return <section className="panel"><p role="alert">Could not load live settings: {error.message}</p></section>;
  const { settings, receipts, demo } = data;
  const isRefused = permission === 'denied' || permission === 'unsupported';
  // Windows takes over from a refused browser, so the hook is unable to notify only once Windows is known not to be available (Failure 32).
  const isUnable = isRefused && windows !== undefined && !windows.available;

  // The first time the hook is switched on is when the browser is asked.
  async function setNotify(on: boolean) {
    if (on && permission === 'default') setPermission(await askPermission());
    update.mutate({ notifyOn: on });
  }

  return (
    <section className="panel">
      <h2>Live</h2>
      <p>File watching is always on. The settings below are kept by the server and apply to every open tab.</p>
      <p>
        <label>
          <input type="checkbox" role="switch" checked={settings.hookRoute} disabled={demo} onChange={(e) => update.mutate({ hookRoute: e.target.checked })} /> Claude Code hook route: a
          hook event makes the watcher read early
        </label>
        {demo && <OffInDemo />}
      </p>
      <ReceiptLine kind="hook" receipt={receipts.hook} startedAt={receipts.startedAt} />
      <p>
        <label>
          <input type="checkbox" role="switch" checked={settings.notifyOn} disabled={demo} onChange={(e) => void setNotify(e.target.checked)} /> Notify hook: notify with the wake cost before
          the cache goes cold
        </label>
        {demo && <OffInDemo />}
      </p>
      <p>
        <label className="field">
          Minutes before the cache goes cold
          <MinutesField saved={settings.notifyBeforeMinutes} save={(minutes) => update.mutateAsync({ notifyBeforeMinutes: minutes })} />
        </label>
      </p>
      {hook && <HookLine hook={hook} />}
      <p>
        {windows?.available ? (
          <label className="field">
            Notify channel:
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
          </label>
        ) : (
          'Notify channel: Browser.'
        )}
      </p>
      <p>A fired notify goes to this channel, and to the other one when this one cannot deliver.</p>
      <p>
        <label>
          <input type="checkbox" role="switch" checked={settings.rewriteAlerts} disabled={demo} onChange={(e) => update.mutate({ rewriteAlerts: e.target.checked })} /> Rewrite alerts: notify
          when a new request rewrites <Count n={20_000} /> or more for {causeName('model switch')}, {causeName('early prefix change')} or {causeName('unknown')}
        </label>
        {demo && <OffInDemo />}
      </p>
      {serverSettings && <p>Rewrites in the loaded logs that would have sent an alert: {serverSettings.alertCount === 0 ? 'none' : serverSettings.alertCount}.</p>}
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
          <CodeBlock label="removal command" file="Windows PowerShell" text={windows.removeCommand} />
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
        Paste one of these into Claude Code's settings to make the hook route work, the one for where Claude Code runs. cachewise never writes it there. The
        command gives up after a second and always exits 0, so a stopped server never blocks Claude Code.
      </p>
      <CodeBlock
        label="hook snippet"
        file={SETTINGS_PATH}
        text={data.hookSnippet}
        windows={{ file: SETTINGS_PATH_WINDOWS, text: data.hookSnippetPowerShell }}
        canCopy={!demo}
      />
      <h3>Status line snippet</h3>
      <p>
        Paste this into Claude Code's settings to show Claude Code's own reading of the cache on each live card, beside cachewise's. It prints a short cache
        line in the status line and sends the session id and Claude Code's cache reading to 127.0.0.1 and your port, and nothing else of the status line
        input. It is the same text for sh, Git Bash, PowerShell and cmd, and it gives up on a stopped server within a fraction of a second. cachewise does
        not write the settings file, and there is no switch here: pasting the snippet is what turns the report on.
      </p>
      <ul>
        <li>Needs Claude Code 2.1.251 or later; the miss causes need 2.1.260 or later.</li>
        <li>Reports the main conversation only.</li>
        <li>Checked in the terminal CLI. The VS Code extension's panel has not been checked.</li>
        <li>Claude Code takes one status line per settings file, so pasting this replaces a status line already there.</li>
      </ul>
      <CodeBlock label="status line snippet" file={SETTINGS_PATH} text={data.statusLineSnippet} canCopy={!demo} />
      <ReceiptLine kind="statusLine" receipt={receipts.statusLine} startedAt={receipts.startedAt} />
    </section>
  );
}

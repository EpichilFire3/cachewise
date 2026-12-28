import { useEffect, useRef, useState } from 'react';
import type { Receipt } from '../../core/statusLine';
import { formatHourMinute } from '../../core/wording';
import type { LiveResponse } from '../../server/liveRoutes';
import { useLive, useUpdateLiveSettings } from '../api/live';
import { askPermission, currentPermission, type Permission } from '../lib/notify';
import { useDisplayMode } from '../lib/displayMode';
import { formatMinutes } from '../lib/format';
import { routeFragment } from '../lib/route';
import { Snippet } from './Snippet';

const SETTINGS = <a href={routeFragment({ name: 'settings' })}>Settings</a>;
const SETTINGS_FILE = (
  <>
    <code>~/.claude/settings.json</code> (<code>%USERPROFILE%\.claude\settings.json</code> on Windows)
  </>
);

/** When each step connected, once setup is done: both routes have had a post and the notification (the notify setting alone) is on; otherwise null. */
export function setupTimes({ receipts, settings }: Pick<LiveResponse, 'receipts' | 'settings'>): { statusLineAt: number; hookAt: number } | null {
  const { firstHookAt, firstStatusLineAt } = receipts;
  return firstHookAt !== null && firstStatusLineAt !== null && settings.notifyOn ? { statusLineAt: firstStatusLineAt, hookAt: firstHookAt } : null;
}

/** The warning for a connected route whose last post came from a session the log folder does not hold; a route with no post has no receipt and no warning. */
function NotInLogs({ post, receipt }: { post: string; receipt: Receipt<string> | null }) {
  if (receipt?.sessionName !== null) return null;
  return (
    <p className="warn" role="status">
      The last {post} came from a session that is not in the log folder cachewise reads, so it shows on no card. {SETTINGS} shows what cachewise last received.
    </p>
  );
}

/** The warning for a browser that refuses or lacks notifications while the notification goes to it; the setting stays on, because the Windows channel can take over. */
function Refused({ live, permission }: { live: LiveResponse; permission: Permission }) {
  if (live.demo || live.settings.notifyChannel !== 'browser' || (permission !== 'denied' && permission !== 'unsupported')) return null;
  return (
    <p className="warn" role="status">
      This browser {permission === 'denied' ? 'refused notifications' : 'does not support notifications'}, so it cannot show the notification. Allow them for this page, or pick another channel in {SETTINGS}.
    </p>
  );
}

/** Home's "Set up in two steps": each step's snippet and a status that follows the live state, so it changes with no reload when the first report arrives; once both work, one line. */
export function Setup({ isTarget }: { isTarget: boolean }) {
  const { data: live, isPending, error } = useLive();
  const update = useUpdateLiveSettings();
  const [permission, setPermission] = useState(currentPermission);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (isTarget) heading.current?.focus();
  }, [isTarget]);

  // The first press is when the browser is asked, as on Settings.
  async function turnOn() {
    if (permission === 'default') setPermission(await askPermission());
    update.mutate({ notifyOn: true, hookRoute: true });
  }

  return (
    <section className="panel">
      <h2 ref={heading} tabIndex={-1}>
        Set up in two steps
      </h2>
      {isPending && <p role="status">Loading...</p>}
      {error && <p role="alert">Could not load the setup steps: {error.message}</p>}
      {live && !error && <Steps live={live} permission={permission} turnOn={() => void turnOn()} saveError={update.error} isSaving={update.isPending} />}
    </section>
  );
}

interface StepsProps {
  live: LiveResponse;
  permission: Permission;
  turnOn: () => void;
  saveError: Error | null;
  isSaving: boolean;
}

function Steps({ live, permission, turnOn, saveError, isSaving }: StepsProps) {
  const { receipts, settings, demo } = live;
  const { firstHookAt, firstStatusLineAt } = receipts;
  const isAccessible = useDisplayMode() === 'accessible';
  const status = (firstAt: number | null) =>
    demo ? 'nothing to connect in the demo' : firstAt === null ? `waiting for the first report since cachewise started at ${formatHourMinute(receipts.startedAt)}` : `connected at ${formatHourMinute(firstAt)}`;

  const done = setupTimes(live);
  if (done) {
    return (
      <>
        <p>
          Setup is done: status line connected at {formatHourMinute(done.statusLineAt)}, notification on and connected at {formatHourMinute(done.hookAt)}. Change it in {SETTINGS}.
        </p>
        <NotInLogs post="status line report" receipt={receipts.statusLine} />
        <NotInLogs post="hook post" receipt={receipts.hook} />
        <Refused live={live} permission={permission} />
      </>
    );
  }

  return (
    <>
      {demo && <p>Demo data: nothing to connect here. Run cachewise without --demo to set it up for your own sessions.</p>}
      <h3>1. Put the clock in your status line</h3>
      <p>Claude Code's status line shows how much of the cache window is left, and each Live card shows Claude Code's own reading beside cachewise's.</p>
      <p>
        Paste this into {SETTINGS_FILE}, merged with what is there. cachewise never writes that file. It replaces a status line already there and needs Claude Code 2.1.251 or later.
      </p>
      <Snippet text={live.statusLineSnippet} label="status line snippet" canCopy={!demo} />
      <p>Status: {status(firstStatusLineAt)}</p>
      <NotInLogs post="status line report" receipt={receipts.statusLine} />
      <h3>2. Get told before the cache goes cold</h3>
      <p>
        cachewise sends a notification {formatMinutes(settings.notifyBeforeMinutes)} before a session's cache goes cold, with what coming back late would cost. A hook tells it the moment a turn ends.
      </p>
      <p>
        Paste this into {SETTINGS_FILE}, merged with what is there. cachewise never writes that file.
      </p>
      <h4>macOS, Linux, WSL, Git Bash</h4>
      <Snippet text={live.hookSnippet} label="hook snippet" canCopy={!demo} />
      <details open={isAccessible || undefined}>
        <summary>Windows PowerShell</summary>
        <Snippet text={live.hookSnippetPowerShell} label="Windows PowerShell hook snippet" canCopy={!demo} />
      </details>
      <p>Status: {status(firstHookAt)}</p>
      <NotInLogs post="hook post" receipt={receipts.hook} />
      {!demo && settings.notifyChannel === 'browser' && <p>The notification goes to this browser, so a cachewise tab has to stay open for it.</p>}
      {!demo && !settings.notifyOn && (
        <p>
          <button type="button" className="primary" disabled={isSaving} onClick={turnOn}>
            Turn on the notification
          </button>
          {saveError && <span role="alert"> Could not save the setting: {saveError.message}</span>}
        </p>
      )}
      <Refused live={live} permission={permission} />
    </>
  );
}

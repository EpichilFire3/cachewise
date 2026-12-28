import type { Receipt } from '../../core/statusLine';
import type { LiveResponse } from '../../server/liveRoutes';
import { useLive } from '../api/live';
import { CodeBlock, SETTINGS_PATH, SETTINGS_PATH_WINDOWS } from '../components/CodeBlock';
import { Column } from '../components/Column';
import { ConnectionChip } from '../components/ConnectionChip';
import { routeFragment } from '../lib/route';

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
      The last {post} came from a session that is not in the log folder cachewise reads, so it shows on no card.
    </p>
  );
}

/** A step's version badge and the status that follows the live state, so it changes with no reload when the first report arrives. */
function StepStatus({ version, demo, at }: { version: string; demo?: true; at: number | null }) {
  return (
    <p className="setting-control" role="status">
      <span className="badge">Requires Claude Code {version}+</span>
      <ConnectionChip demo={demo} at={at} />
    </p>
  );
}

function Steps({ live }: { live: LiveResponse }) {
  const { receipts, demo } = live;
  return (
    <>
      <section className="panel">
        <h2>1. Show the cache clock in your status line</h2>
        <p>Shows the cache clock in Claude Code&apos;s status line and on Live cards. Sends only the session id and cache reading to this machine. Replaces an existing status line.</p>
        <StepStatus version="2.1.251" demo={demo} at={receipts.firstStatusLineAt} />
        <CodeBlock label="status line snippet" file={SETTINGS_PATH} text={live.statusLineSnippet} canCopy={!demo} />
        <NotInLogs post="status line report" receipt={receipts.statusLine} />
      </section>
      <section className="panel">
        <h2>2. Get a warning before the cache goes cold</h2>
        <p>
          A hook tells cachewise when a turn ends. Merge it with any hooks you have, then turn the warning on in <a href={routeFragment({ name: 'settings' })}>Settings</a>.
        </p>
        <StepStatus version="2.1.84" demo={demo} at={receipts.firstHookAt} />
        <CodeBlock
          label="hook snippet"
          file={SETTINGS_PATH}
          text={live.hookSnippet}
          windows={{ file: SETTINGS_PATH_WINDOWS, text: live.hookSnippetPowerShell }}
          canCopy={!demo}
        />
        <NotInLogs post="hook post" receipt={receipts.hook} />
      </section>
    </>
  );
}

/** The one screen with the setup snippets: two steps, each with its status. */
export function Setup() {
  const { data: live, isPending, error } = useLive();
  return (
    <Column title="Connect Claude Code">
      <div className="details">
        <p>cachewise never writes this file; you paste it.</p>
        {live?.demo && !error && <p>Demo data: there is nothing to connect.</p>}
        {isPending && <p role="status">Loading...</p>}
        {error && <p role="alert">Could not load the setup steps: {error.message}</p>}
      </div>
      {live && !error && <Steps live={live} />}
    </Column>
  );
}

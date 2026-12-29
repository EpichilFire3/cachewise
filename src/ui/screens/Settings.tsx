import { useEffect } from 'react';
import { WAKE_CAUSES } from '../../core/sessions';
import { formatPriceDate } from '../../core/wording';
import { PRICES_ID } from '../lib/route';
import type { SettingsResponse } from '../../server/app';
import { useSettings } from '../api/history';
import { useWindowsStatus } from '../api/live';
import { CodeBlock } from '../components/CodeBlock';
import { Column } from '../components/Column';
import { CopyPath } from '../components/CopyPath';
import { DisplayModeSwitch } from '../components/DisplayModeSwitch';
import { NoLogs } from '../components/NoLogs';
import { useDisplayMode } from '../lib/displayMode';
import { LiveSettings } from './LiveSettings';

/** Drawn whatever the settings' load state, so a narrow screen always has the switch (Behaviour 15). */
function DisplayPanel() {
  return (
    <section className="panel">
      <h2>Display</h2>
      <DisplayModeSwitch />
    </section>
  );
}

/** The heading the "How costs are estimated" line on every screen points at. */

function Prices({ prices }: { prices: SettingsResponse['prices'] }) {
  const entries = Object.entries(prices);
  // ISO dates, so the latest sorts last.
  const checked = entries.map(([, p]) => p.checked).sort().at(-1);
  return (
    <section className="panel">
      <h2 id={PRICES_ID} tabIndex={-1}>
        Prices
      </h2>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Model</th>
              <th>Input ($ per 1M)</th>
              <th>Output ($ per 1M)</th>
              <th>Write 5 min</th>
              <th>Write 1 h</th>
              <th>Read</th>
            </tr>
          </thead>
          <tbody>
            {entries.map(([model, p]) => (
              <tr key={model}>
                <td data-label="Model">{model}</td>
                <td className="num" data-label="Input ($ per 1M)">${p.inputPerM}</td>
                <td className="num" data-label="Output ($ per 1M)">${p.outputPerM}</td>
                <td className="num" data-label="Write 5 min">{p.write5mMult}x</td>
                <td className="num" data-label="Write 1 h">{p.write1hMult}x</td>
                <td className="num" data-label="Read">{p.readMult}x</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {checked && <p>Prices last checked {formatPriceDate(checked)}. Costs are estimates.</p>}
      {entries.some(([, p]) => !p.verified) && <p>Unconfirmed prices give a range of 0.8x to 1.25x, shown on hover.</p>}
    </section>
  );
}

/** What the Windows channel has written outside the home folder, and how to remove it; nothing where the channel is not available. */
function WindowsFiles() {
  const { data: windows } = useWindowsStatus();
  if (!windows?.available) return null;
  if (!windows.hasEntry && !windows.hasIcon) return <p>Nothing has been written for Windows notifications yet.</p>;
  return (
    <>
      <p>
        For its Windows notifications cachewise has written the registry entry <code>{windows.entry}</code> and the icon file <code>{windows.iconPath}</code>. The next Windows notification registers
        whichever is missing again. To remove both, run this in Windows PowerShell:
      </p>
      <CodeBlock label="removal command" file="Windows PowerShell" text={windows.removeCommand} />
    </>
  );
}

function ParseReport({ data }: { data: SettingsResponse }) {
  const r = data.report;
  const rows: [string, string | number][] = [
    ['Files', `${data.filesTotal}, read from disk this start: ${data.filesRead}`],
    ['Lines read', r.linesRead],
    ['Lines skipped as unparseable', r.skipped],
    ['User entries with cause "other"', r.otherUser],
    ['Task notifications with no starting tool call', r.orphanNotifications],
    ['Requests with cache writes but no TTL split', r.unsplitWrites],
    ['Negative request gaps treated as zero', r.negativeGaps],
    ...WAKE_CAUSES.map((cause): [string, number] => [`Wakeups: ${cause}`, r.wakeCauses[cause]]),
  ];
  return (
    <>
      <h3>Parse report</h3>
      <dl className="report">
        {rows.map(([label, value]) => (
          <div key={label} className="row">
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

/** One closed disclosure, open in Accessible: the home folder and the parse report. */
function Diagnostics({ data }: { data: SettingsResponse }) {
  const isExact = useDisplayMode() === 'accessible';
  return (
    <section className="panel">
      <h2>Diagnostics</h2>
      <details open={isExact || undefined}>
        <summary>Home folder and parse report</summary>
        <div className="details">
          <h3>Home folder</h3>
          <dl className="report">
            <dt>Path</dt>
            <dd>
              <CopyPath path={data.homeDir} label="home folder path" />
            </dd>
            <dt>Holds</dt>
            <dd>The parse cache, the settings file, the hook log and the marks file. A prices.json you put there replaces the shipped prices.</dd>
            <dt>Who can read it</dt>
            <dd>{data.isWindows ? "On native Windows, private through your user profile's own permissions, not through file modes." : 'Only you: mode 0700, files 0600.'}</dd>
          </dl>
          <WindowsFiles />
          <ParseReport data={data} />
        </div>
      </details>
    </section>
  );
}

export function Settings({ section }: { section?: 'prices' }) {
  const { data, isPending, error } = useSettings();
  const isLoaded = data !== undefined;
  useEffect(() => {
    if (section === 'prices' && isLoaded) document.getElementById(PRICES_ID)?.focus({ preventScroll: true });
  }, [section, isLoaded]);

  return (
    <Column title="Settings">
      {data && !data.found && (
        <section className="panel">
          <NoLogs logDir={data.logDir} />
        </section>
      )}
      <LiveSettings />
      {isPending && <section className="panel"><p role="status">Loading settings...</p></section>}
      {error && <section className="panel"><p role="alert">Could not load settings: {error.message}</p></section>}
      {data && !error && <Prices prices={data.prices} />}
      <DisplayPanel />
      {data && !error && <Diagnostics data={data} />}
    </Column>
  );
}

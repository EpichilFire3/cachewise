import { WAKE_CAUSES } from '../../core/sessions';
import { useEffect } from 'react';
import { useSettings } from '../api/history';
import { NoLogs } from '../components/NoLogs';
import { Column } from '../components/Column';
import { DisplayModeSwitch } from '../components/DisplayModeSwitch';
import { LiveSettings } from './LiveSettings';

/** Drawn whatever the settings' load state, so a narrow screen always has the switch (Behaviour 15). */
function DisplayPanel() {
  return (
    <section className="panel">
      <h2>Display</h2>
      <DisplayModeSwitch />
      <p>
        <small>Accessible mode prints every figure in full, every icon label and colour word as text, shows every action all the time and turns animation off. It applies to every screen and is kept in this browser.</small>
      </p>
    </section>
  );
}

/** The heading the "How costs are estimated" line on every screen points at. */
const PRICES_HEADING = 'settings-prices';

export function Settings({ section }: { section?: 'prices' }) {
  const { data, isPending, error } = useSettings();
  const isLoaded = data !== undefined;
  useEffect(() => {
    if (section === 'prices' && isLoaded) document.getElementById(PRICES_HEADING)?.focus();
  }, [section, isLoaded]);

  if (isPending) return <Column title="Settings"><DisplayPanel /><section className="panel"><p role="status">Loading settings...</p></section></Column>;
  if (error) return <Column title="Settings"><DisplayPanel /><section className="panel"><p role="alert">Could not load settings: {error.message}</p></section></Column>;
  const r = data.report;

  return (
    <Column title="Settings">
      {!data.found && (
        <section className="panel">
          <NoLogs logDir={data.logDir} />
        </section>
      )}
      <DisplayPanel />
      <LiveSettings />
      <section className="panel">
        <h2>Home folder</h2>
        <p>
          cachewise keeps its own files in <code>{data.homeDir}</code>: the parse cache, the settings file, the hook log and the marks file. The Windows notification channel also writes the registry entry and the icon file named in the Windows channel section above.{' '}
          {data.isWindows
            ? "On native Windows the folder is private through your user profile's own permissions, not through file modes."
            : 'The folder is private to you: mode 0700, files 0600.'}
        </p>
      </section>
      <section className="panel">
        <h2 id={PRICES_HEADING} tabIndex={-1}>
          Price file
        </h2>
        <p>
          API prices per million tokens. A user copy at <code>{data.homeDir}/prices.json</code> replaces the shipped file.
        </p>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Model</th>
                <th>Input ($ per 1M tokens)</th>
                <th>Output ($ per 1M tokens)</th>
                <th>5-min write</th>
                <th>1-hour write</th>
                <th>Read</th>
                <th>Checked</th>
                <th>Verified</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(data.prices).map(([model, p]) => (
                <tr key={model}>
                  <td data-label="Model">{model}</td>
                  <td className="num" data-label="Input ($ per 1M tokens)">${p.inputPerM}</td>
                  <td className="num" data-label="Output ($ per 1M tokens)">${p.outputPerM}</td>
                  <td className="num" data-label="5-min write">{p.write5mMult}x</td>
                  <td className="num" data-label="1-hour write">{p.write1hMult}x</td>
                  <td className="num" data-label="Read">{p.readMult}x</td>
                  <td data-label="Checked">{p.checked}</td>
                  <td data-label="Verified">{p.verified ? 'verified' : 'unverified'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="panel">
        <h2>Parse report</h2>
        <dl className="report">
          <dt>Files</dt>
          <dd>
            {data.filesTotal}, read from disk this start:{' '}
            {data.filesRead}
          </dd>
          <dt>Lines read</dt>
          <dd>
            {r.linesRead}
          </dd>
          <dt>Lines skipped as unparseable</dt>
          <dd>
            {r.skipped}
          </dd>
          <dt>User entries with cause "other"</dt>
          <dd>
            {r.otherUser}
          </dd>
          <dt>Task notifications with no starting tool call</dt>
          <dd>
            {r.orphanNotifications}
          </dd>
          <dt>Requests with cache writes but no TTL split</dt>
          <dd>
            {r.unsplitWrites}
          </dd>
          <dt>Negative request gaps treated as zero</dt>
          <dd>
            {r.negativeGaps}
          </dd>
          {WAKE_CAUSES.map((cause) => (
            <div key={cause} className="row">
              <dt>Wakeups: {cause}</dt>
              <dd>
                {r.wakeCauses[cause]}
              </dd>
            </div>
          ))}
        </dl>
      </section>
    </Column>
  );
}

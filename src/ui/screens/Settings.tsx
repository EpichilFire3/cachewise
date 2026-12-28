import { WAKE_CAUSES } from '../../core/sessions';
import { perMillion } from '../../core/wording';
import { useSettings } from '../api/history';
import { NoLogs } from '../components/NoLogs';
import { Column } from '../components/Column';
import { DisplayModeSwitch } from '../components/DisplayModeSwitch';
import { Tip } from '../components/Tip';
import { LiveSettings } from './LiveSettings';

/** Drawn whatever the settings' load state, so a narrow screen always has the switch (Behaviour 15). */
function DisplayPanel() {
  return (
    <section className="panel">
      <h2>Display</h2>
      <DisplayModeSwitch />
      <p>
        <small>Accessible mode prints every working, icon label and colour word as text, shows every action all the time and turns animation off. It applies to every screen and is kept in this browser.</small>
      </p>
    </section>
  );
}

export function Settings() {
  const { data, isPending, error } = useSettings();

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
        <h2>Price file</h2>
        <p>
          API prices per million tokens. A user copy at <code>{data.homeDir}/prices.json</code> replaces the shipped file.
        </p>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Model</th>
                <th>Input</th>
                <th>Output</th>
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
                  <td className="num" data-label="Input">{perMillion(p.inputPerM)}</td>
                  <td className="num" data-label="Output">{perMillion(p.outputPerM)}</td>
                  <td className="num" data-label="5-min write">x{p.write5mMult}</td>
                  <td className="num" data-label="1-hour write">x{p.write1hMult}</td>
                  <td className="num" data-label="Read">x{p.readMult}</td>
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
            <Tip tip="files found under the log folder; the rest of them came from the parse cache">{data.filesTotal}</Tip>, read from disk this start:{' '}
            <Tip tip={`files read from disk this start; the other ${data.filesTotal - data.filesRead} of ${data.filesTotal} files found were reused from the parse cache`}>{data.filesRead}</Tip>
          </dd>
          <dt>Lines read</dt>
          <dd>
            <Tip tip="non-empty lines that parsed as JSON">{r.linesRead}</Tip>
          </dd>
          <dt>Lines skipped as unparseable</dt>
          <dd>
            <Tip tip="a half-written last line is not counted">{r.skipped}</Tip>
          </dd>
          <dt>User entries with cause "other"</dt>
          <dd>
            <Tip tip="user entries no classification rule matched">{r.otherUser}</Tip>
          </dd>
          <dt>Task notifications with no starting tool call</dt>
          <dd>
            <Tip tip="task notifications with no tool-use id, or whose id names no earlier background tool call">{r.orphanNotifications}</Tip>
          </dd>
          <dt>Requests with cache writes but no TTL split</dt>
          <dd>
            <Tip tip="requests with cache writes the log gave without a 5-minute and 1-hour split">{r.unsplitWrites}</Tip>
          </dd>
          <dt>Negative request gaps treated as zero</dt>
          <dd>
            <Tip tip="requests whose timestamp is earlier than the request before them in the log">{r.negativeGaps}</Tip>
          </dd>
          {WAKE_CAUSES.map((cause) => (
            <div key={cause} className="row">
              <dt>Wakeups: {cause}</dt>
              <dd>
                <Tip tip={`wakeups in away gaps whose cause is ${cause}`}>{r.wakeCauses[cause]}</Tip>
              </dd>
            </div>
          ))}
        </dl>
      </section>
    </Column>
  );
}

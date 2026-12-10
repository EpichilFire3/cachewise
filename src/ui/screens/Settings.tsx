import { WAKE_CAUSES } from '../../core/sessions';
import { useSettings } from '../api/history';
import { NoLogs } from '../components/NoLogs';
import { Tip } from '../components/Tip';

export function Settings() {
  const { data, isPending, error } = useSettings();

  if (isPending) return <p>Loading settings...</p>;
  if (error) return <p role="alert">Could not load settings: {error.message}</p>;
  const r = data.report;

  return (
    <section>
      <h1>Settings</h1>
      {!data.found && <NoLogs logDir={data.logDir} />}
      <h2>Price file</h2>
      <p>
        Prices per million tokens. A user copy at <code>{data.homeDir}/prices.json</code> replaces the shipped file.
      </p>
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
              <td>{model}</td>
              <td className="num">${p.inputPerM}</td>
              <td className="num">${p.outputPerM}</td>
              <td className="num">x{p.write5mMult}</td>
              <td className="num">x{p.write1hMult}</td>
              <td className="num">x{p.readMult}</td>
              <td>{p.checked}</td>
              <td>{p.verified ? 'verified' : 'unverified'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h2>Parse report</h2>
      <dl className="report">
        <dt>Files</dt>
        <dd>
          <Tip tip="files found under the log folder; the rest of them came from the parse cache">{data.filesTotal}</Tip>, read from disk this start: {data.filesRead}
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
        <dd>{r.orphanNotifications}</dd>
        <dt>Requests with cache writes but no TTL split</dt>
        <dd>{r.unsplitWrites}</dd>
        <dt>Negative request gaps treated as zero</dt>
        <dd>{r.negativeGaps}</dd>
        {WAKE_CAUSES.map((cause) => (
          <div key={cause} className="row">
            <dt>Wakeups: {cause}</dt>
            <dd>{r.wakeCauses[cause]}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

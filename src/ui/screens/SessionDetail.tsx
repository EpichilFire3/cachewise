import { useState } from 'react';
import type { ModelPrice } from '../../core/pricing';
import type { AwayGapView, RunView, TimelineView } from '../../core/sessions';
import { useSession, useSessions } from '../api/history';
import { ApiError } from '../lib/api';
import { NoLogs } from '../components/NoLogs';
import { Tip } from '../components/Tip';
import { formatDuration, formatMoney, formatTime, requestTip } from '../lib/format';

const ROW_LIMIT = 200;

interface TimelineProps {
  timeline: TimelineView;
  prices: Record<string, ModelPrice>;
}

function Timeline({ timeline, prices }: TimelineProps) {
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? timeline.requests : timeline.requests.slice(0, ROW_LIMIT);

  return (
    <>
      <table>
        <thead>
          <tr>
            <th>Time</th>
            <th>Model</th>
            <th>Badge</th>
            <th>Gap</th>
            <th>Stop</th>
            <th>Cost</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((r, i) => (
            <tr key={`${r.ts}-${i}`}>
              <td>{formatTime(r.ts)}</td>
              <td>{r.model}</td>
              <td>
                <Tip tip={`${r.tokens.read} read, ${r.tokens.write5m + r.tokens.write1h + r.tokens.writeUnsplit} written`}>
                  <span className={`badge ${r.badge}`}>{r.badge}</span>
                </Tip>
              </td>
              <td className="num">{r.gapMs === null ? '-' : <Tip tip="time since the previous request on this timeline">{formatDuration(r.gapMs)}</Tip>}</td>
              <td>{r.stop}</td>
              <td className="num">
                <Tip tip={requestTip(r, prices[r.model])}>{r.cost ? formatMoney(r.cost) : <span className="warn">no price</span>}</Tip>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!showAll && timeline.requests.length > ROW_LIMIT && (
        <button type="button" onClick={() => setShowAll(true)}>
          Show all {timeline.requests.length} requests
        </button>
      )}
    </>
  );
}

function Timelines({ timelines, prices }: { timelines: TimelineView[]; prices: Record<string, ModelPrice> }) {
  return (
    <>
      {timelines.map((t) => (
        <div key={t.segment}>
          <h3>
            Segment {t.segment + 1} <small>{t.requests.length} requests, cache timeline starts cold</small>
          </h3>
          <Timeline timeline={t} prices={prices} />
        </div>
      ))}
    </>
  );
}

function Gap({ gap }: { gap: AwayGapView }) {
  return (
    <li>
      <Tip tip={`from the end-of-turn request at ${formatTime(gap.start)} to ${gap.end ? `the human prompt at ${formatTime(gap.end)}` : 'the end of the log'}`}>
        {formatTime(gap.start)}, {gap.end ? formatDuration(gap.end - gap.start) : 'open, no human prompt yet'}
      </Tip>
      {gap.busy && (
        <>
          {' '}
          <Tip tip="a background task was running during this gap">
            <span className="badge busy">busy {formatDuration(gap.overlapMs)}</span>
          </Tip>
        </>
      )}
      {gap.wakeups.length > 0 && (
        <ul>
          {gap.wakeups.map((w, i) => (
            <li key={`${w.ts}-${i}`}>
              wakeup at {formatTime(w.ts)}: {w.cause}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function Run({ run, prices }: { run: RunView; prices: Record<string, ModelPrice> }) {
  return (
    <details>
      <summary>
        {run.id}: {run.requestCount} requests, <Tip tip="sum of this run's priced requests">{formatMoney(run.cost)}</Tip>
        {run.unpriced > 0 && <span className="warn"> - {run.unpriced} no price</span>}
      </summary>
      <Timelines timelines={run.timelines} prices={prices} />
    </details>
  );
}

export function SessionDetail({ id, onBack }: { id: string; onBack: () => void }) {
  const { data, isPending, error } = useSession(id);
  const listing = useSessions();

  if (isPending) return <p>Loading session...</p>;
  const missing = error instanceof ApiError && error.status === 404;
  if ((missing || !data) && listing.data && (!listing.data.found || missing)) {
    return (
      <section>
        <button type="button" onClick={onBack}>
          Back to Sessions
        </button>
        <NoLogs logDir={listing.data.logDir} />
      </section>
    );
  }
  if (error) return <p role="alert">Could not load session: {error.message}</p>;

  return (
    <section>
      <button type="button" onClick={onBack}>
        Back to Sessions
      </button>
      <h1>{data.project}</h1>
      <p>
        {data.id}, {data.requestCount} requests, actual cost{' '}
        <Tip tip={`own requests plus ${data.subagents.length} subagent runs\nprices checked ${[...new Set(Object.values(data.prices).map((p) => p.checked))].join(', ') || 'n/a'}`}>
          {formatMoney(data.cost)}
        </Tip>
        {data.unpriced > 0 && <span className="warn"> - {data.unpriced} requests have no price and are left out</span>}
      </p>
      <h2>Requests</h2>
      <Timelines timelines={data.timelines} prices={data.prices} />
      <h2>Away gaps</h2>
      {data.awayGaps.length === 0 ? <p>No away gaps.</p> : <ul>{data.awayGaps.map((g) => <Gap key={g.start} gap={g} />)}</ul>}
      <h2>Subagent runs</h2>
      {data.subagents.length === 0 ? <p>No subagent runs.</p> : data.subagents.map((run) => <Run key={run.id} run={run} prices={data.prices} />)}
    </section>
  );
}

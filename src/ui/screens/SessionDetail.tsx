import { useState } from 'react';
import type { HookRecord } from '../../core/live';
import { priceOf, type ModelPrice } from '../../core/pricing';
import type { Rewrite } from '../../core/rewrites';
import { costInputs, tokenTotal, type AwayGapView, type RequestView, type RunView, type SessionView, type TimelineView } from '../../core/sessions';
import { useSession, useSessions } from '../api/history';
import { isNotFound } from '../lib/api';
import { Details, DetailsButton } from '../components/Details';
import { NoLogs } from '../components/NoLogs';
import { Tip } from '../components/Tip';
import { causeLabel, costTip, forkTip, formatDuration, formatTokens, requestTip, rewriteCostTip, rewriteTip, runName, tokensTip, unpricedTip } from '../lib/format';
import { formatMoney, formatTime, sessionName } from '../../core/wording';

const ROW_LIMIT = 200;

function gapTip(r: RequestView): string {
  if (r.prevTs === null) return '';
  const lines = [`between the request at ${formatTime(r.prevTs)} and this one at ${formatTime(r.ts)}`];
  if (r.ts < r.prevTs) lines.push('this timestamp runs backwards in the log, so the gap is counted as zero');
  return lines.join('\n');
}

/** The rewrite cause with its hover; a compaction says its own call is not in the log (Behaviour 13). */
function RewriteCause({ rewrite }: { rewrite: Rewrite }) {
  return (
    <>
      <Tip tip={rewriteTip(rewrite)}>{causeLabel(rewrite)}</Tip>
      {rewrite.cause === 'compaction' && <small> the compaction's own call is not in the log, so not in the cost; this row is the first request after it</small>}
    </>
  );
}

function ExtraCost({ rewrite, prices, model }: { rewrite: Rewrite; prices: Record<string, ModelPrice>; model: string }) {
  return <Tip tip={rewriteCostTip(rewrite, priceOf(prices, model))}>{rewrite.extra ? formatMoney(rewrite.extra) : <span className="warn">no price</span>}</Tip>;
}

interface RewriteRow {
  ts: number;
  conversation: string;
  model: string;
  rewrite: Rewrite;
}

/** Every rewrite of the session and its subagent runs, earliest first, whatever the requests tables show. */
function rewriteRows(session: SessionView): RewriteRow[] {
  const rowsOf = (conversation: string, timelines: TimelineView[]): RewriteRow[] =>
    timelines.flatMap((t) => t.requests.flatMap((r) => (r.rewrite ? [{ ts: r.ts, conversation, model: r.model, rewrite: r.rewrite }] : [])));
  return [
    ...rowsOf('this session', session.timelines),
    ...session.subagents.flatMap((run) => rowsOf(runName(run.task, session), run.timelines)),
  ].sort((a, b) => a.ts - b.ts);
}

function Rewrites({ session }: { session: SessionView }) {
  const rows = rewriteRows(session);
  if (rows.length === 0) return <p>No rewrites in this session.</p>;
  return (
    <Details>
      <DetailsButton of="the rewrites" />
      <table>
        <thead>
          <tr>
            <th>Time</th>
            <th>Conversation</th>
            <th>Rewrite cause</th>
            <th className="num">Rewritten tokens</th>
            <th className="num">Extra cost</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={`${row.ts}-${i}`}>
              <td>{formatTime(row.ts)}</td>
              <td>{row.conversation}</td>
              <td>
                <RewriteCause rewrite={row.rewrite} />
              </td>
              <td className="num">{formatTokens(row.rewrite.tokens)}</td>
              <td className="num">
                <ExtraCost rewrite={row.rewrite} prices={session.prices} model={row.model} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Details>
  );
}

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
            <th>Rewrite</th>
            <th className="num">Cost</th>
            <th className="num">Tokens</th>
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
              <td className="num">{r.gapMs === null ? '-' : <Tip tip={gapTip(r)}>{formatDuration(r.gapMs)}</Tip>}</td>
              <td>{r.stop}</td>
              <td>
                {r.rewrite && (
                  <>
                    <RewriteCause rewrite={r.rewrite} /> {formatTokens(r.rewrite.tokens)}, <ExtraCost rewrite={r.rewrite} prices={prices} model={r.model} />
                  </>
                )}
              </td>
              <td className="num">
                <Tip tip={requestTip(r, priceOf(prices, r.model))}>{r.cost ? formatMoney(r.cost) : <span className="warn">no price</span>}</Tip>
              </td>
              <td className="num">
                <Tip tip={tokensTip(r.tokens)}>{formatTokens(tokenTotal(r.tokens))}</Tip>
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
          <Details>
            <h3>
              Segment {t.segment + 1}{' '}
              <small>
                <Tip tip="distinct message ids in this segment, between compaction markers">{t.requests.length}</Tip> requests, cache timeline starts cold
              </small>
            </h3>
            <DetailsButton of="the requests table of this segment" />
            <Timeline timeline={t} prices={prices} />
          </Details>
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
          <Tip tip={`background task time overlapping this gap, from ${formatTime(gap.start)} to ${gap.end ? formatTime(gap.end) : 'the end of the log'}: ${formatDuration(gap.overlapMs)}`}>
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

const CHANNEL_NAMES = { browser: 'the browser', windows: 'Windows' } as const;

/** Which channel showed a fired notify; a record from before the channels existed names none. */
const channelLine = (record: HookRecord): string => (record.channel ? ` by ${CHANNEL_NAMES[record.channel]}` : '');

/** Why a fired notify was not delivered, for each channel that could not (Behaviour 16); a record from before the channels reads as it did. */
function reasonLine({ reasons, tabOpen }: HookRecord): string {
  if (!reasons) return tabOpen ? 'the tab did not show it' : 'no tab open';
  return [reasons.browser, reasons.windows && `Windows: ${reasons.windows}`].filter(Boolean).join('; ');
}

function Notify({ record }: { record: HookRecord }) {
  const costs = record.wakeNow === null || record.wakeCold === null ? '' : `, wake cost now ${formatMoney(record.wakeNow, 2)}, after expiry ${formatMoney(record.wakeCold, 2)}`;
  const outcome = record.kind === 'missed' ? 'missed: server not running' : record.delivered ? `notified${channelLine(record)}` : `not delivered: ${reasonLine(record)}`;
  return (
    <li>
      <Tip tip={`the notify for the away gap from ${formatTime(record.awayStart)} was due at ${formatTime(record.dueAt)}`}>
        {formatTime(record.at)}: {outcome}
      </Tip>
      {costs}
    </li>
  );
}

function Run({ run, session, prices }: { run: RunView; session: SessionView; prices: Record<string, ModelPrice> }) {
  const requests = run.timelines.flatMap((t) => t.requests);
  const inputs = costInputs(requests, prices);
  return (
    <details>
      <summary>
        <Tip tip={`subagent run ${run.id}`}>{runName(run.task, session)}</Tip>: <Tip tip="distinct message ids in this subagent run's file">{run.requestCount}</Tip> requests,{' '}
        <Tip tip={costTip("sum of this run's priced requests", inputs)}>{formatMoney(run.cost)}</Tip>,{' '}
        <Tip tip={tokensTip(inputs.tokens)}>{formatTokens(tokenTotal(inputs.tokens))}</Tip>
        {run.unpriced > 0 && (
          <span className="warn">
            {' '}
            - <Tip tip={unpricedTip(requests)}>{run.unpriced}</Tip> no price
          </span>
        )}
      </summary>
      <Timelines timelines={run.timelines} prices={prices} />
    </details>
  );
}

export function SessionDetail({ id, onBack }: { id: string; onBack: () => void }) {
  const { data, isPending, error } = useSession(id);
  const listing = useSessions();

  if (isPending) return <><h1>Session</h1><p role="status">Loading session...</p></>;
  const missing = isNotFound(error);
  // The list decides between "no session" and "no logs", so a not-found answer waits for it rather than showing the alert.
  if (missing && listing.isPending) return <><h1>Session</h1><p role="status">Loading session...</p></>;
  if ((missing || !data) && listing.data && (!listing.data.found || missing)) {
    return (
      <section>
        <button type="button" onClick={onBack}>
          Back to Sessions
        </button>
        <h1>Session</h1>
        {listing.data.found ? (
          <p className="empty" role="status">
            No session with this id.
          </p>
        ) : (
          <NoLogs logDir={listing.data.logDir} />
        )}
      </section>
    );
  }
  if (error) return <><h1>Session</h1><p role="alert">Could not load session: {error.message}</p></>;

  const allRequests = [...data.timelines, ...data.subagents.flatMap((r) => r.timelines)].flatMap((t) => t.requests);
  const inputs = costInputs(allRequests, data.prices);

  return (
    <section>
      <button type="button" className="back" onClick={onBack}>
        Back to Sessions
      </button>
      <Details>
        <h1>
          <Tip tip={`session ${data.id}${forkTip(data.forkedFrom)}`}>{sessionName(data)}</Tip>
        </h1>
        <DetailsButton of="the session summary" />
        <p>
          project {data.project}, <Tip tip="distinct message ids in the session file, subagent runs not included">{data.requestCount}</Tip> requests, actual cost{' '}
          <Tip tip={costTip(`own requests plus ${data.subagents.length} subagent runs`, inputs)}>{formatMoney(data.cost)}</Tip>,{' '}
          <Tip tip={tokensTip(inputs.tokens)}>{formatTokens(tokenTotal(inputs.tokens))}</Tip>
          {data.unpriced > 0 && (
            <span className="warn">
              {' '}
              - <Tip tip={unpricedTip(allRequests)}>{data.unpriced}</Tip> requests have no price and are left out
            </span>
          )}
        </p>
      </Details>
      <h2>Rewrites</h2>
      <Rewrites session={data} />
      <h2>Requests</h2>
      <Timelines timelines={data.timelines} prices={data.prices} />
      <h2>Away gaps</h2>
      {data.awayGaps.length === 0 ? (
        <p>No away gaps.</p>
      ) : (
        <Details>
          <DetailsButton of="the away gaps" />
          <ul>{data.awayGaps.map((g) => <Gap key={g.start} gap={g} />)}</ul>
        </Details>
      )}
      <h2>Notifications</h2>
      {data.notifies.length === 0 ? (
        <p>No notifications.</p>
      ) : (
        <Details>
          <DetailsButton of="the notifications" />
          <ul>{data.notifies.map((r) => <Notify key={`${r.awayStart}-${r.kind}`} record={r} />)}</ul>
        </Details>
      )}
      <h2>Subagent runs</h2>
      {data.subagents.length === 0 ? (
        <p>No subagent runs.</p>
      ) : (
        <Details>
          <DetailsButton of="the subagent run summaries" />
          {data.subagents.map((run) => (
            <Run key={run.id} run={run} session={data} prices={data.prices} />
          ))}
        </Details>
      )}
    </section>
  );
}

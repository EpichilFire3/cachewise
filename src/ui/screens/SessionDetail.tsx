import { Fragment, useEffect, useState } from 'react';
import { inputTokensAt, type HookRecord } from '../../core/live';
import { sessionSentences } from '../../core/sessionSentence';
import { markKey, stripMarks, type StripMark } from '../../core/turnStrip';
import { tokenTotal, type AwayGapView, type RunView, type TimelineView, type WakeupView } from '../../core/sessions';
import { useSession, useSessions } from '../api/history';
import { isNotFound } from '../lib/api';
import { requestRowId, routeFragment, routeTitle } from '../lib/route';
import { Capped } from '../components/Capped';
import { CauseCell } from '../components/CauseCell';
import { CostCell, Dollars, Statement, TokenCell } from '../components/Figure';
import { CostsNote } from '../components/CostsNote';
import { NoLogs } from '../components/NoLogs';
import { Rewrites } from '../components/Rewrites';
import { Column } from '../components/Column';
import { RunName } from '../components/RunName';
import { SessionSentences } from '../components/SessionSentences';
import { TurnStrip } from '../components/TurnStrip';
import { Cue } from '../components/Cue';
import { useDisplayMode } from '../lib/displayMode';
import { costTotal, estimate, formatDayTime, fullDollars, formatDuration, formatHourMinute, priced, sessionName, unpricedTokens, windowHeading } from '../../core/wording';

const ROW_LIMIT = 200;
const RUN_LIMIT = 10;
/** From this many consecutive wakeups of one cause, an away gap shows them as one line. */
const FOLD_FROM = 3;

/** The request a press on the turn strip named; each press makes a new one, so the same mark pressed twice moves the focus twice. */
interface Target {
  key: string;
  segment: number;
}

interface TimelineProps {
  timeline: TimelineView;
  /** Given for the session's own conversation, whose rows the turn strip reaches and which alone carry ids; a subagent run's rows would repeat them. */
  target?: Target | null;
}

function Timeline({ timeline, target }: TimelineProps) {
  const isExact = useDisplayMode() === 'accessible';
  const isTargeted = target?.segment === timeline.segment;
  return (
    <Capped items={timeline.requests} cap={ROW_LIMIT} isForcedOpen={isTargeted}>
      {(shown) => (
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Time</th>
                <th>Model</th>
                <th>Badge</th>
                <th>Gap</th>
                <th>Stop</th>
                <th>Rewrite</th>
                <th className="num">Tokens</th>
                <th className="num">Cost</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r, i) => (
                <tr
                  key={`${r.ts}-${i}`}
                  id={target === undefined ? undefined : requestRowId(markKey(timeline.segment, r.logIndex))}
                  tabIndex={target === undefined ? undefined : -1}
                  className={isTargeted && target.key === markKey(timeline.segment, r.logIndex) ? 'row-target' : undefined}
                >
                  <td data-label="Time">{formatDayTime(r.ts)}</td>
                  <td data-label="Model">{r.model}</td>
                  <td data-label="Badge">
                    <span className={`badge ${r.badge}`}>
                      <Cue kind={r.badge} /> {r.badge}
                    </span>
                  </td>
                  <td className="num" data-label="Gap">{r.gapMs === null ? '-' : formatDuration(r.gapMs)}</td>
                  <td data-label="Stop">{r.stop}</td>
                  <td data-label="Rewrite">
                    {r.rewrite && (
                      <>
                        <CauseCell rewrite={r.rewrite} /> {r.rewrite.extra ? `(${isExact ? fullDollars(r.rewrite.extra) : estimate(r.rewrite.extra.point)} more)` : <span className="warn">no price</span>}
                      </>
                    )}
                  </td>
                  <td className="num" data-label="Tokens">
                    <TokenCell n={tokenTotal(r.tokens)} />
                  </td>
                  <td className="num" data-label="Cost">
                    <CostCell tokens={tokenTotal(r.tokens)} cost={r.cost} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Capped>
  );
}

function Timelines({ timelines, target }: { timelines: TimelineView[]; target?: Target | null }) {
  return (
    <>
      {timelines.map((t) => (
        <Fragment key={t.segment}>
          <h3>
            Segment {t.segment + 1}, {windowHeading(t)} <small>{t.requests.length} requests, cache timeline starts cold</small>
          </h3>
          <Timeline timeline={t} target={target} />
        </Fragment>
      ))}
    </>
  );
}

/** Stretches of at least FOLD_FROM consecutive wakeups with one cause become one array; the others stay single. */
function foldWakeups(wakeups: WakeupView[]): (WakeupView | WakeupView[])[] {
  const out: (WakeupView | WakeupView[])[] = [];
  for (let i = 0; i < wakeups.length; ) {
    let end = i + 1;
    while (wakeups[end]?.cause === wakeups[i]?.cause) end++;
    const stretch = wakeups.slice(i, end);
    if (stretch.length >= FOLD_FROM) out.push(stretch);
    else out.push(...stretch);
    i = end;
  }
  return out;
}

function Wakeup({ wakeup }: { wakeup: WakeupView }) {
  return (
    <li>
      wakeup at {formatDayTime(wakeup.ts)}: {wakeup.cause}
    </li>
  );
}

function FoldedWakeups({ wakeups }: { wakeups: WakeupView[] }) {
  return (
    <li>
      {wakeups.length} {wakeups[0]?.cause}, {formatHourMinute(wakeups[0]?.ts ?? 0)}-{formatHourMinute(wakeups.at(-1)?.ts ?? 0)}
      <Capped items={wakeups} cap={0}>
        {(shown) => shown.length > 0 && <ul>{shown.map((w, i) => <Wakeup key={`${w.ts}-${i}`} wakeup={w} />)}</ul>}
      </Capped>
    </li>
  );
}

function Gap({ gap }: { gap: AwayGapView }) {
  return (
    <li>
      {formatDayTime(gap.start)}, {gap.end ? formatDuration(gap.end - gap.start) : 'open, no human prompt yet'}
      {gap.busy && (
        <>
          {' '}
          <span className="badge busy">
            <Cue kind="busy" /> {formatDuration(gap.overlapMs)}
          </span>
        </>
      )}
      {gap.wakeups.length > 0 && (
        <ul>
          {foldWakeups(gap.wakeups).map((w, i) =>
            Array.isArray(w) ? (
              <FoldedWakeups key={`${w[0]?.ts}-${i}`} wakeups={w} />
            ) : (
              <Wakeup key={`${w.ts}-${i}`} wakeup={w} />
            ),
          )}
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

/** The two costs of a fired notify, with the input side of the session's latest request then: the tokens both price (Behaviour 16, Failure 27). */
function WakeLine({ record: { wakeNow, wakeCold }, tokens }: { record: HookRecord; tokens: number | null }) {
  if (wakeNow === null || wakeCold === null) return null;
  if (tokens === null) {
    return (
      <>
        , token count not in the log: wake cost now <Dollars cost={wakeNow} />, after expiry <Dollars cost={wakeCold} />
      </>
    );
  }
  return (
    <>
      , wake cost now: re-reads <Statement tokens={tokens} cost={wakeNow} />, after expiry: rewrites it for <Dollars cost={wakeCold} />
    </>
  );
}

function Notify({ record, tokens }: { record: HookRecord; tokens: number | null }) {
  const outcome = record.kind === 'missed' ? 'missed: server not running' : record.delivered ? `notified${channelLine(record)}` : `not delivered: ${reasonLine(record)}`;
  return (
    <li>
      {formatDayTime(record.at)}: {outcome}
      <WakeLine record={record} tokens={tokens} />
    </li>
  );
}

function Run({ run }: { run: RunView }) {
  const isExact = useDisplayMode() === 'accessible';
  const total = costTotal(run.cost, run.inputs);
  return (
    <details open={isExact || undefined}>
      <summary>
        <RunName task={run.task} />: {run.requestCount} requests, <Statement {...priced(total)} />
        {unpricedTokens(total, isExact)}
        {run.unpriced > 0 && <span className="warn"> - {run.unpriced} no price</span>}
      </summary>
      <Timelines timelines={run.timelines} />
    </details>
  );
}

/** A plain link to the list: the route hook's hashchange listener changes the screen, as it does for every other link. */
function BackLink() {
  return <a href={routeFragment({ name: 'sessions' })}>Back to Sessions</a>;
}

export function SessionDetail({ id }: { id: string }) {
  const { data, isPending, error } = useSession(id);
  const listing = useSessions();
  const [target, setTarget] = useState<Target | null>(null);
  const isExact = useDisplayMode() === 'accessible';

  // The row exists once the press has rendered the list open; focus and scrolling are the DOM's, which only an effect can reach.
  useEffect(() => {
    if (!target) return;
    const row = document.getElementById(requestRowId(target.key));
    row?.focus();
    row?.scrollIntoView({ block: 'center' });
  }, [target]);

  const title = data ? `${sessionName(data)} - cachewise` : routeTitle({ name: 'session', id });
  useEffect(() => {
    document.title = title;
  }, [title]);

  if (isPending) return <Column title="Session"><section className="panel"><p role="status">Loading session...</p></section></Column>;
  const missing = isNotFound(error);
  // The list decides between "no session" and "no logs", so a not-found answer waits for it rather than showing the alert.
  if (missing && listing.isPending) return <Column title="Session"><section className="panel"><p role="status">Loading session...</p></section></Column>;
  if ((missing || !data) && listing.data && (!listing.data.found || missing)) {
    return (
      <Column title="Session">
        <section className="panel">
          <BackLink />
          {listing.data.found ? (
            <p className="empty" role="status">
              No session with this id. The link may be old, or its log was removed; Back to Sessions lists the sessions there are.
            </p>
          ) : (
            <NoLogs logDir={listing.data.logDir} />
          )}
        </section>
      </Column>
    );
  }
  if (error) return <Column title="Session"><section className="panel"><p role="alert">Could not load session: {error.message}</p></section></Column>;

  const total = costTotal(data.cost, data.inputs);
  const byCost = [...data.subagents].sort((a, b) => b.cost.point - a.cost.point);
  const sentences = sessionSentences(data);
  const marks = stripMarks(data);

  return (
    <section>
      <h1>{sessionName(data)}</h1>
      <CostsNote />
      {sentences.length > 0 && (
        <section className="panel">
          <SessionSentences sentences={sentences} />
          <TurnStrip marks={marks} onPress={(mark: StripMark) => setTarget({ key: mark.key, segment: mark.segment })} />
        </section>
      )}
      <section className="panel">
        <BackLink />
        <p>
          project {data.project}, {data.requestCount} requests, <Statement {...priced(total)} />
          {unpricedTokens(total, isExact)}
          {data.unpriced > 0 && <span className="warn"> - {data.unpriced} requests have no price and are left out</span>}
        </p>
      </section>
      <Rewrites session={data} />
      <section className="panel">
        <h2>Requests</h2>
        <Timelines timelines={data.timelines} target={target} />
      </section>
      {data.awayGaps.length > 0 && (
        <section className="panel">
          <h2>Away gaps</h2>
          <ul>{data.awayGaps.map((g) => <Gap key={g.start} gap={g} />)}</ul>
        </section>
      )}
      {data.notifies.length > 0 && (
        <section className="panel">
          <h2>Notifications</h2>
          <ul>{data.notifies.map((r) => <Notify key={`${r.awayStart}-${r.kind}`} record={r} tokens={inputTokensAt(data, r.at)} />)}</ul>
        </section>
      )}
      {data.subagents.length > 0 && (
        <section className="panel">
          <h2>Subagent runs</h2>
          <Capped items={byCost} cap={RUN_LIMIT}>
            {(shown) => shown.map((run) => <Run key={run.id} run={run} />)}
          </Capped>
        </section>
      )}
    </section>
  );
}

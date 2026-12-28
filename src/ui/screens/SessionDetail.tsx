import { Fragment, useEffect, useState } from 'react';
import { TipRow } from '../components/TipRow';
import { inputTokensAt, type HookRecord } from '../../core/live';
import { priceOf, type ModelPrice } from '../../core/pricing';
import { sessionSentences } from '../../core/sessionSentence';
import { markKey, stripMarks, type StripMark } from '../../core/turnStrip';
import { sessionRequests, tokenTotal, type AwayGapView, type RequestView, type RunView, type TimelineView, type WakeupView } from '../../core/sessions';
import { useSession, useSessions } from '../api/history';
import { isNotFound } from '../lib/api';
import { requestRowId, routeFragment, routeTitle } from '../lib/route';
import { Capped } from '../components/Capped';
import { CauseCell } from '../components/CauseCell';
import { ExtraCostCell } from '../components/ExtraCostCell';
import { NoLogs } from '../components/NoLogs';
import { Rewrites } from '../components/Rewrites';
import { Column } from '../components/Column';
import { RunName } from '../components/RunName';
import { Sentence } from '../components/Sentence';
import { SessionSentences } from '../components/SessionSentences';
import { TurnStrip } from '../components/TurnStrip';
import { Cue } from '../components/Cue';
import { Tip } from '../components/Tip';
import { WithWorkings } from '../components/WithWorkings';
import { costTip, formatTokens, nameTip, projectTip, requestTip, tokensTip, unpricedTip } from '../lib/format';
import { costStatement, costTotal, formatDuration, formatHourMinute, formatMoney, formatTime, sessionName, totalStatement, unpricedTokens, windowHeading } from '../../core/wording';

const ROW_LIMIT = 200;
const RUN_LIMIT = 10;
/** From this many consecutive wakeups of one cause, an away gap shows them as one line. */
const FOLD_FROM = 3;

function gapTip(r: RequestView): string {
  if (r.prevTs === null) return '';
  const lines = [`between the request at ${formatTime(r.prevTs)} and this one at ${formatTime(r.ts)}`];
  if (r.ts < r.prevTs) lines.push('this timestamp runs backwards in the log, so the gap is counted as zero');
  return lines.join('\n');
}

/** The request a press on the turn strip named; each press makes a new one, so the same mark pressed twice moves the focus twice. */
interface Target {
  key: string;
  segment: number;
}

interface TimelineProps {
  timeline: TimelineView;
  prices: Record<string, ModelPrice>;
  /** Given for the session's own conversation, whose rows the turn strip reaches and which alone carry ids; a subagent run's rows would repeat them. */
  target?: Target | null;
}

function Timeline({ timeline, prices, target }: TimelineProps) {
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
                <th className="num">Cost at API prices</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r, i) => {
                const cost = costStatement(tokenTotal(r.tokens), r.cost, { form: 'short' });
                return (
                  <TipRow
                    cols={8}
                    key={`${r.ts}-${i}`}
                    id={target === undefined ? undefined : requestRowId(markKey(timeline.segment, r.logIndex))}
                    tabIndex={target === undefined ? undefined : -1}
                    className={isTargeted && target.key === markKey(timeline.segment, r.logIndex) ? 'row-target' : undefined}
                  >
                    <td data-label="Time">{formatTime(r.ts)}</td>
                    <td data-label="Model">{r.model}</td>
                    <td data-label="Badge">
                      <Tip tip={`${r.tokens.read} read, ${r.tokens.write5m + r.tokens.write1h + r.tokens.writeUnsplit} written`}>
                        <span className={`badge ${r.badge}`}>
                          <Cue kind={r.badge} /> {r.badge}
                        </span>
                      </Tip>
                    </td>
                    <td className="num" data-label="Gap">{r.gapMs === null ? '-' : <Tip tip={gapTip(r)}>{formatDuration(r.gapMs)}</Tip>}</td>
                    <td data-label="Stop">{r.stop}</td>
                    <td data-label="Rewrite">
                      {r.rewrite && (
                        <>
                          <CauseCell rewrite={r.rewrite} /> <ExtraCostCell rewrite={r.rewrite} prices={prices} model={r.model} more />
                        </>
                      )}
                    </td>
                    <td className="num" data-label="Tokens">
                      <Tip tip={tokensTip(r.tokens)}>{formatTokens(tokenTotal(r.tokens))}</Tip>
                    </td>
                    <td className="num" data-label="Cost at API prices">
                      <Tip tip={requestTip(r, priceOf(prices, r.model))}>
                        {r.cost ? cost : <span className="warn">{cost}</span>}
                      </Tip>
                    </td>
                  </TipRow>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Capped>
  );
}

function Timelines({ timelines, prices, target }: { timelines: TimelineView[]; prices: Record<string, ModelPrice>; target?: Target | null }) {
  return (
    <>
      {timelines.map((t) => (
        <Fragment key={t.segment}>
          <WithWorkings>
            <h3>
              Segment {t.segment + 1}, {windowHeading(t)}{' '}
              <small>
                <Tip tip="distinct message ids in this segment, between compaction markers">{t.requests.length}</Tip> requests, cache timeline starts cold
              </small>
            </h3>
          </WithWorkings>
          <Timeline timeline={t} prices={prices} target={target} />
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
      wakeup at {formatTime(wakeup.ts)}: {wakeup.cause}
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
      <Tip tip={`from the end-of-turn request at ${formatTime(gap.start)} to ${gap.end ? `the human prompt at ${formatTime(gap.end)}` : 'the end of the log'}`}>
        {formatTime(gap.start)}, {gap.end ? formatDuration(gap.end - gap.start) : 'open, no human prompt yet'}
      </Tip>
      {gap.busy && (
        <>
          {' '}
          <Tip tip={`background task time overlapping this gap, from ${formatTime(gap.start)} to ${gap.end ? formatTime(gap.end) : 'the end of the log'}: ${formatDuration(gap.overlapMs)}`}>
            <span className="badge busy">
              <Cue kind="busy" /> {formatDuration(gap.overlapMs)}
            </span>
          </Tip>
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
function wakeLine(record: HookRecord, tokens: number | null): string {
  const { wakeNow, wakeCold } = record;
  if (wakeNow === null || wakeCold === null) return '';
  if (tokens === null) return `, token count not in the log: wake cost now about ${formatMoney(wakeNow, 2)}, after expiry about ${formatMoney(wakeCold, 2)}`;
  return `, wake cost now: re-reads ${costStatement(tokens, wakeNow, { decimals: 2 })}, after expiry: rewrites ${costStatement(tokens, wakeCold, { decimals: 2 })}`;
}

function Notify({ record, tokens }: { record: HookRecord; tokens: number | null }) {
  const costs = wakeLine(record, tokens);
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

function Run({ run, prices }: { run: RunView; prices: Record<string, ModelPrice> }) {
  const requests = run.timelines.flatMap((t) => t.requests);
  const { inputs } = run;
  const total = costTotal(run.cost, inputs);
  // The summary's workings print after the whole fold, not after the summary, where a closed fold would hide them.
  return (
    <WithWorkings>
      <details>
        <summary>
          <RunName task={run.task} />: <Tip tip="distinct message ids in this subagent run's file">{run.requestCount}</Tip> requests,{' '}
          <Tip tip={costTip("sum of this run's priced requests", inputs)}>{totalStatement(total)}</Tip>
          {unpricedTokens(total)}
          {run.unpriced > 0 && (
            <span className="warn">
              {' '}
              - <Tip tip={unpricedTip(requests)}>{run.unpriced}</Tip> no price
            </span>
          )}
        </summary>
        <Timelines timelines={run.timelines} prices={prices} />
      </details>
    </WithWorkings>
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

  const allRequests = sessionRequests(data);
  const { inputs } = data;
  const total = costTotal(data.cost, inputs);
  const byCost = [...data.subagents].sort((a, b) => b.cost.point - a.cost.point);
  const sentences = sessionSentences(data);
  const marks = stripMarks(data);

  return (
    <section>
      <WithWorkings>
        <h1>
          {nameTip(data) ? <Tip tip={nameTip(data)}>{sessionName(data)}</Tip> : sessionName(data)}
        </h1>
      </WithWorkings>
      {sentences.length > 0 && (
        <section className="panel">
          <SessionSentences sentences={sentences} />
          <TurnStrip marks={marks} onPress={(mark: StripMark) => setTarget({ key: mark.key, segment: mark.segment })} />
        </section>
      )}
      <section className="panel">
        <BackLink />
        <Sentence>
          project <Tip tip={projectTip(data)}>{data.project}</Tip>, <Tip tip="distinct message ids in the session file, subagent runs not included">{data.requestCount}</Tip> requests,{' '}
          <Tip tip={costTip(`own requests plus ${data.subagents.length} subagent runs`, inputs)}>{totalStatement(total, { form: 'full' })}</Tip>
          {unpricedTokens(total)}
          {data.unpriced > 0 && (
            <span className="warn">
              {' '}
              - <Tip tip={unpricedTip(allRequests)}>{data.unpriced}</Tip> requests have no price and are left out
            </span>
          )}
        </Sentence>
      </section>
      <section className="panel">
        <h2>Rewrites</h2>
        <Rewrites session={data} />
      </section>
      <section className="panel">
        <h2>Requests</h2>
        <Timelines timelines={data.timelines} prices={data.prices} target={target} />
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
          <p>Costs are at API prices.</p>
          <ul>{data.notifies.map((r) => <Notify key={`${r.awayStart}-${r.kind}`} record={r} tokens={inputTokensAt(data, r.at)} />)}</ul>
        </section>
      )}
      {data.subagents.length > 0 && (
        <section className="panel">
          <h2>Subagent runs</h2>
          <p>Costs are at API prices.</p>
          <Capped items={byCost} cap={RUN_LIMIT}>
            {(shown) => shown.map((run) => <Run key={run.id} run={run} prices={data.prices} />)}
          </Capped>
        </section>
      )}
    </section>
  );
}

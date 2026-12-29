import { useEffect, useState, type ReactNode } from 'react';
import { firstClient } from '../../core/continue';
import { inputTokensAt, isColdAt, type HookRecord } from '../../core/live';
import { sessionLead } from '../../core/sessionLead';
import { stripMarks, type StripMark } from '../../core/turnStrip';
import type { RunView, SessionView } from '../../core/sessions';
import { useContinue, useSession, useSessions } from '../api/history';
import { useLive } from '../api/live';
import { isNotFound } from '../lib/api';
import { useClient } from '../lib/client';
import { requestRowId, routeFragment, routeTitle } from '../lib/route';
import { useNow } from '../lib/useNow';
import { Capped } from '../components/Capped';
import { CountCell, Dollars, Statement } from '../components/Figure';
import { CostsNote } from '../components/CostsNote';
import { NoLogs } from '../components/NoLogs';
import { Column } from '../components/Column';
import { Reopen } from '../components/Reopen';
import { RequestsTable } from '../components/RequestsTable';
import { RunName } from '../components/RunName';
import { TurnStrip } from '../components/TurnStrip';
import { useDisplayMode } from '../lib/displayMode';
import { costTotal, exactTokens, formatDayTime, formatDuration, formatTokens, priced, sessionName, unpricedTokens, usd } from '../../core/wording';

const RUN_LIMIT = 10;

/** The request a press on the turn strip named; each press makes a new one, so the same mark pressed twice moves the focus twice. */
interface Target {
  key: string;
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
        , token count not in the log: replying then cost <Dollars cost={wakeNow} />, after expiry <Dollars cost={wakeCold} />
      </>
    );
  }
  return (
    <>
      , replying then reuses <Statement tokens={tokens} cost={wakeNow} />, after expiry re-reads them for <Dollars cost={wakeCold} />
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
      <RequestsTable marks={stripMarks({ timelines: run.timelines, awayGaps: [], compactionCalls: run.compactionCalls })} calls={run.compactionCalls} />
    </details>
  );
}

/** Figures each under its own name. */
function Values({ values }: { values: [string, ReactNode][] }) {
  return (
    <dl className="values">
      {values.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The Reopen of the page's header, in the client's form; a Working session has none. */
function HeaderReopen({ session }: { session: SessionView }) {
  const { data, error } = useContinue();
  const [client] = useClient(data ? firstClient(data.sessions) : null);
  const card = useLive().data?.cards.find((c) => c.sessionId === session.id);
  const now = useNow();
  if (card?.state === 'working' && !isColdAt(card, now)) return null;
  if (!client) return error ? <p role="alert">Could not load sessions: {error.message}</p> : null;
  const ownName = data?.sessions.find((s) => s.id === session.id)?.marks?.name;
  return <Reopen id={session.id} name={sessionName(session)} ownName={ownName} projectPath={session.projectPath} client={client} />;
}

function Overview({ session, marks, ownName }: { session: SessionView; marks: StripMark[]; ownName: string | undefined }) {
  const isExact = useDisplayMode() === 'accessible';
  const total = costTotal(session.cost, session.inputs);
  const { cost } = priced(total);
  const models = [...new Set(marks.map((m) => m.request.model))];
  const fork = session.forkedFrom;
  return (
    <section className="panel">
      <Values
        values={[
          ['Project', session.project],
          ['Requests', session.requestCount],
          ['Tokens', <CountCell n={total.tokens} />],
          ['Cost', cost ? <Dollars cost={cost} /> : <span className="warn">no price</span>],
          ['Model', models.join(', ') || '-'],
          ...(ownName !== undefined && session.title !== null && session.title !== ownName ? [['Original title', session.title] satisfies [string, ReactNode]] : []),
          ...(fork ? [['Forked from', fork.session ? <a href={routeFragment({ name: 'session', id: fork.id })}>{sessionName(fork.session)}</a> : 'a session no longer in the log folder'] satisfies [string, ReactNode]] : []),
        ]}
      />
      {unpricedTokens(total, isExact) && <p>{(isExact ? exactTokens : formatTokens)(total.tokens - total.pricedTokens)} have no price and are not in the cost.</p>}
      {session.unpriced > 0 && <p className="warn">{session.unpriced} requests have no price and are left out</p>}
      <HeaderReopen session={session} />
    </section>
  );
}

function Lead({ marks }: { marks: StripMark[] }) {
  const { count, tokens, extra, costliest } = sessionLead(marks);
  const gap = costliest?.breakGap;
  return (
    <Values
      values={[
        ['Re-reads', count],
        ['Costliest break', costliest && gap?.end != null ? `${formatDuration(gap.end - gap.start)}, ${formatDayTime(costliest.request.ts)}` : '-'],
        ['Tokens re-read', <CountCell n={tokens} />],
        ['Extra cost', count === 0 ? usd(0) : extra ? <Dollars cost={extra} /> : <span className="warn">no price</span>],
      ]}
    />
  );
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

  const missing = isNotFound(error);
  // The person's own name for the session, which the list carries and the session's own payload does not.
  const ownName = listing.data?.sessions.find((s) => s.id === id)?.marks?.name;
  const title = data ? `${ownName ?? sessionName(data)} - cachewise` : missing && listing.data?.found ? 'Session not found - cachewise' : routeTitle({ name: 'session', id });
  useEffect(() => {
    document.title = title;
  }, [title]);

  if (isPending) return <Column title="Session"><section className="panel"><p role="status">Loading session...</p></section></Column>;
  // The list decides between "no session" and "no logs", so a not-found answer waits for it rather than showing the alert.
  if (missing && listing.isPending) return <Column title="Session"><section className="panel"><p role="status">Loading session...</p></section></Column>;
  const sessions = <a href={routeFragment({ name: 'sessions' })}>All sessions</a>;
  if ((missing || !data) && listing.data && !listing.data.found) {
    return (
      <Column title="Session">
        <section className="panel">
          {sessions}
          <NoLogs logDir={listing.data.logDir} />
        </section>
      </Column>
    );
  }
  if (missing && listing.data) {
    return (
      <Column title="Session not found">
        <section className="panel">
          <p className="empty" role="status">
            No session with this id.
          </p>
          {sessions}
        </section>
      </Column>
    );
  }
  if (error) return <Column title="Session"><section className="panel"><p role="alert">Could not load session: {error.message}</p></section></Column>;

  const byCost = [...data.subagents].sort((a, b) => b.cost.point - a.cost.point);
  const marks = stripMarks(data);
  const name = ownName ?? sessionName(data);

  return (
    <section>
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <a href={routeFragment({ name: 'sessions' })}>All sessions</a> / <span aria-current="page">{name}</span>
      </nav>
      <h1>{name}</h1>
      <CostsNote />
      <Overview session={data} marks={marks} ownName={ownName} />
      {marks.length > 0 && (
        <section className="panel">
          <Lead marks={marks} />
          <TurnStrip marks={marks} onPress={(mark: StripMark) => setTarget({ key: mark.key })} />
        </section>
      )}
      {(marks.length > 0 || data.compactionCalls.length > 0) && (
        <section className="panel">
          <h2>Requests</h2>
          <RequestsTable key={data.id} marks={marks} calls={data.compactionCalls} target={target} />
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
          <h2>Helper runs</h2>
          <Capped items={byCost} cap={RUN_LIMIT}>
            {(shown) => shown.map((run) => <Run key={run.id} run={run} />)}
          </Capped>
        </section>
      )}
    </section>
  );
}

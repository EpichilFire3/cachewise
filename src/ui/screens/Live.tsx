import { sortCards, sumExposure, type LiveCard as Card } from '../../core/live';
import { formatDayTime, formatTokens, sessionName, totalStatement, unpricedTokens } from '../../core/wording';
import { useSessions } from '../api/history';
import { useLive } from '../api/live';
import { CheckPlanUsage } from '../components/CheckPlanUsage';
import { LiveCard } from '../components/LiveCard';
import { NoLogs } from '../components/NoLogs';
import { Column } from '../components/Column';
import { NameTip, SessionCost } from '../components/SessionTips';
import { Tip } from '../components/Tip';
import { EXPOSURE_NOTE, projectTip } from '../lib/format';
import { routeFragment } from '../lib/route';
import { useNow } from '../lib/useNow';

/** The open sessions' exposure to a change that rewrites every cache; the cards that are cold have nothing left to rewrite. */
function ExposureLine({ cards }: { cards: Card[] }) {
  const { warm, tokens, pricedTokens, extra, unpriced } = sumExposure(cards, useNow());
  if (warm === 0) {
    return (
      <p>
        Exposure: no warm sessions, so a change that rewrites the cache would cost nothing now. The <a href={routeFragment({ name: 'guide', section: 'live-card' })}>Guide</a> explains exposure.
      </p>
    );
  }
  const priced = warm - unpriced;
  const total = { cost: extra, tokens, pricedTokens };
  const tip = `${formatTokens(tokens)}: the last request's uncached input, reads and writes of each warm session; the extra cost is the ${formatTokens(pricedTokens)} of the ${priced} priced at the write price of each session's cache window less their read price`;
  return (
    <p>
      Exposure: a tools or plugin change now would rewrite{' '}
      <Tip tip={tip}>{totalStatement(total, { form: 'full', more: true, decimals: 2 })}</Tip>
      {unpricedTokens(total)} across {warm} warm {warm === 1 ? 'session' : 'sessions'}
      {unpriced > 0 && <span className="warn"> ({unpriced} could not be priced: no price for its model)</span>}. <small>This {EXPOSURE_NOTE}.</small>
    </p>
  );
}

const RECENT_LIMIT = 5;

/** With no session live, the sessions that went cold most recently, so the first screen is never blank. */
function RecentSessions() {
  const { data, isPending, error } = useSessions();

  if (isPending) return <section className="panel"><p role="status">Loading recent sessions...</p></section>;
  if (error) return <section className="panel"><p role="alert">Could not load recent sessions: {error.message}</p></section>;
  const recent = [...data.sessions].sort((a, b) => (b.coldSince ?? b.startTs ?? 0) - (a.coldSince ?? a.startTs ?? 0)).slice(0, RECENT_LIMIT);

  return (
    <section className="panel">
      <p>Costs are at API prices.</p>
      <ul>
        {recent.map((s) => (
          <li key={s.id}>
            <a href={routeFragment({ name: 'session', id: s.id })}>{sessionName(s)}</a>
            {' '}
            {/* Live shows the log's name, never the person's own (Out of scope), so the hover carries no marks either. */}
            <NameTip session={{ ...s, marks: undefined }} />{' '}
            <small>
              <Tip tip={projectTip(s)}>{s.project}</Tip>
            </small>
            {', '}
            <SessionCost session={s} form="plain" />
            {s.coldSince !== null && <>, cold since {formatDayTime(s.coldSince)}</>}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Live() {
  const { data, isPending, error } = useLive();
  const now = useNow();

  if (isPending) return <Column title="Live"><section className="panel"><p role="status">Loading live view...</p></section></Column>;
  if (error) return <Column title="Live"><section className="panel"><p role="alert">Could not load the live view: {error.message}</p></section></Column>;
  if (!data.found) return <Column title="Live"><section className="panel"><NoLogs logDir={data.logDir} /></section></Column>;

  return (
    <Column title="Live">
      {data.cards.length > 0 && (
        <small className="block">
          Claude keeps what it has read of your conversation in a cache for a few minutes or an hour after each request. While it is warm your next message is cheap; once it is cold, Claude reads the whole conversation from scratch.{' '}
          <a href={routeFragment({ name: 'guide', section: 'live-card' })}>How to read a Live card</a>
        </small>
      )}
      {data.cards.length === 0 ? (
        <>
          <section className="panel">
            <h2>No live session</h2>
            <p role="status">
              Nothing is running now, so below are your most recent sessions. A card appears here while a Claude Code session is working or its cache is warm. The <a href={routeFragment({ name: 'guide', section: 'live-card' })}>Guide</a> shows how to read it.
            </p>
          </section>
          <RecentSessions />
        </>
      ) : (
        sortCards(data.cards, now).map((card) => <LiveCard key={card.sessionId} card={card} />)
      )}
      <section className="panel">
        <h2>Across your sessions</h2>
        <ExposureLine cards={data.cards} />
        <CheckPlanUsage />
      </section>
    </Column>
  );
}

import { groupCards, sumExposure, type LiveCard as Card } from '../../core/live';
import { formatTokens, totalStatement, unpricedTokens } from '../../core/wording';
import { useLive } from '../api/live';
import { CheckPlanUsage } from '../components/CheckPlanUsage';
import { LiveCard } from '../components/LiveCard';
import { NoLogs } from '../components/NoLogs';
import { Column } from '../components/Column';
import { Sentence } from '../components/Sentence';
import { Tip } from '../components/Tip';
import { EXPOSURE_NOTE } from '../lib/format';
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
    <Sentence>
      Exposure: a tools or plugin change now would rewrite{' '}
      <Tip tip={tip}>{totalStatement(total, { form: 'full', more: true, decimals: 2 })}</Tip>
      {unpricedTokens(total)} across {warm} warm {warm === 1 ? 'session' : 'sessions'}
      {unpriced > 0 && <span className="warn"> ({unpriced} could not be priced: no price for its model)</span>}. <small>This {EXPOSURE_NOTE}.</small>
    </Sentence>
  );
}

export function Live() {
  const { data, isPending, error } = useLive();
  const now = useNow();

  if (isPending) return <Column title="Live"><section className="panel"><p role="status">Loading live view...</p></section></Column>;
  // With the cards held, a failed refetch leaves them to move and leave by the tab's clock (Failure 34).
  if (error && !data) return <Column title="Live"><section className="panel"><p role="alert">Could not load the live view: {error.message}</p></section></Column>;
  if (!data.found) return <Column title="Live"><section className="panel"><NoLogs logDir={data.logDir} /></section></Column>;

  const { above, group } = groupCards(data, now);
  const guide = routeFragment({ name: 'guide', section: 'live-card' });

  return (
    <Column title="Live">
      {above.length + group.length > 0 && (
        <small className="block">
          Claude keeps what it has read of your conversation in a cache for a few minutes or an hour after each request. While it is warm your next message is cheap; once it is cold, Claude reads the whole conversation from scratch.{' '}
          <a href={guide}>How to read a Live card</a>
        </small>
      )}
      {above.length === 0 && (
        <section className="panel">
          <h2>No live session</h2>
          <p>
            Nothing is running now. Pick up a past session on <a href={routeFragment({ name: 'continue' })}>Continue</a>, or see what your breaks cost on <a href={routeFragment({ name: 'home' })}>Home</a>. A card appears here while a Claude Code session is working or its cache is warm.
          </p>
        </section>
      )}
      {/* One keyed list, so a card that moves into or out of the group is the same element and keeps its open fold. */}
      {[
        ...above.map((card) => <LiveCard key={card.sessionId} card={card} />),
        ...(group.length > 0
          ? [
              <h2 key="just-cold">Just went cold</h2>,
              <p key="just-cold-note" className="group-note">
                The cache window of these sessions has ended. <a href={routeFragment({ name: 'continue' })}>Continue</a> has the command that reopens each one.
              </p>,
            ]
          : []),
        ...group.map((card) => <LiveCard key={card.sessionId} card={card} />),
      ]}
      <section className="panel">
        <h2>Across your sessions</h2>
        <ExposureLine cards={data.cards} />
        <CheckPlanUsage />
      </section>
    </Column>
  );
}

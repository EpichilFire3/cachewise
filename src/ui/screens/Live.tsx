import { groupCards, sumExposure, type LiveCard as Card } from '../../core/live';
import { priced, unpricedTokens } from '../../core/wording';
import { useLive } from '../api/live';
import { CheckPlanUsage } from '../components/CheckPlanUsage';
import { LiveCard } from '../components/LiveCard';
import { NoLogs } from '../components/NoLogs';
import { Column } from '../components/Column';
import { CostsNote } from '../components/CostsNote';
import { Statement } from '../components/Figure';
import { useDisplayMode } from '../lib/displayMode';
import { EXPOSURE_NOTE } from '../lib/format';
import { routeFragment } from '../lib/route';
import { useNow } from '../lib/useNow';

/** What a tools or plugin change would re-read across the warm sessions; the cards that are cold have nothing left to lose. */
function ExposureLine({ cards }: { cards: Card[] }) {
  const { warm, tokens, pricedTokens, cost } = sumExposure(cards, useNow());
  const isExact = useDisplayMode() === 'accessible';
  if (warm === 0) return <p>Changing tools or plugins now costs nothing: there are no warm sessions.</p>;
  const total = { cost, tokens, pricedTokens };
  return (
    <>
      <p>
        Changing tools or plugins now re-reads <Statement {...priced(total)} />
        {unpricedTokens(total, isExact)}.
      </p>
      <small>This {EXPOSURE_NOTE}.</small>
    </>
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

  return (
    <Column title="Live">
      {above.length + group.length > 0 && <CostsNote />}
      <p>Sessions with a running clock. Reply before it reaches zero.</p>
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

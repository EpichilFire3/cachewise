import { sumExposure, type LiveCard as Card } from '../../core/live';
import { formatMoney, formatTokens } from '../../core/wording';
import { useLive } from '../api/live';
import { CheckPlanUsage } from '../components/CheckPlanUsage';
import { LiveCard } from '../components/LiveCard';
import { NoLogs } from '../components/NoLogs';
import { Column } from '../components/Column';
import { Tip } from '../components/Tip';
import { EXPOSURE_NOTE } from '../lib/format';
import { useNow } from '../lib/useNow';

/** The open sessions' exposure to a change that rewrites every cache; the cards that are cold have nothing left to rewrite. */
function ExposureLine({ cards }: { cards: Card[] }) {
  const { warm, tokens, extra, unpriced } = sumExposure(cards, useNow());
  if (warm === 0) return <p>no warm sessions</p>;
  const priced = warm - unpriced;
  const tip = `${formatTokens(tokens)}: the last request's uncached input, reads and writes of each warm session; the extra cost is those tokens at the write price of each session's cache window less their read price, for the ${priced} priced`;
  return (
    <p>
      a tools or plugin change now would re-cache <Tip tip={tip}>{formatTokens(tokens)}</Tip> across {warm} warm {warm === 1 ? 'session' : 'sessions'}
      {priced > 0 && <>, about <Tip tip={tip}>{formatMoney(extra, 2)}</Tip></>}
      {unpriced > 0 && <span className="warn"> ({unpriced} could not be priced: no price for its model)</span>}. <small>This {EXPOSURE_NOTE}.</small>
    </p>
  );
}

export function Live() {
  const { data, isPending, error } = useLive();

  if (isPending) return <Column title="Live"><section className="panel"><p role="status">Loading live view...</p></section></Column>;
  if (error) return <Column title="Live"><section className="panel"><p role="alert">Could not load the live view: {error.message}</p></section></Column>;
  if (!data.found) return <Column title="Live"><section className="panel"><NoLogs logDir={data.logDir} /></section></Column>;

  return (
    <Column title="Live">
      <section className="panel">
        <CheckPlanUsage />
        <ExposureLine cards={data.cards} />
      </section>
      {data.cards.length === 0 ? (
        <p className="empty" role="status">
          no live session
        </p>
      ) : (
        data.cards.map((card) => <LiveCard key={card.sessionId} card={card} />)
      )}
    </Column>
  );
}

import type { HookReplay as Hook, Stake } from '../../core/hook';
import { Statement } from '../components/Figure';
import { useDisplayMode } from '../lib/displayMode';
import { priced, unpricedTokens, type CostTotal } from '../../core/wording';

const stakeTotal = (stake: Stake): CostTotal => ({ cost: stake.money, tokens: stake.tokens, pricedTokens: stake.pricedTokens });

/** The help line under Settings' lead time, from the row of the current lead time: the alerts a day and the most they could have saved, counting the near misses only. */
export function HookLine({ hook }: { hook: Hook }) {
  const isExact = useDisplayMode() === 'accessible';
  const row = hook.rows.find((r) => r.current);
  if (!row) return <>No break to count yet.</>;
  const nearMisses = stakeTotal(row.nearMisses);
  // Under one alert a day a whole number would read as none.
  const perDay = row.perDay >= 1 ? Math.round(row.perDay) : Number(row.perDay.toFixed(1));
  return (
    <>
      About {perDay} {perDay === 1 ? 'alert' : 'alerts'} a day. Saves at most <Statement {...priced(nearMisses)} />
      {unpricedTokens(nearMisses, isExact)}.
    </>
  );
}

import type { HookReplay as Hook, Stake } from '../../core/hook';
import { Statement } from '../components/Figure';
import { useDisplayMode } from '../lib/displayMode';
import { formatMinutes } from '../lib/format';
import { priced, unpricedTokens, type CostTotal } from '../../core/wording';

const NO_GAPS = 'There are no away gaps to replay. An away gap ends when you send a prompt after a reply that ended the turn, so they appear as sessions are used.';

const stakeTotal = (stake: Stake): CostTotal => ({ cost: stake.money, tokens: stake.tokens, pricedTokens: stake.pricedTokens });

/** The one line Settings shows under the hook's timing, from the row of the current M (Behaviour 10). */
export function HookLine({ hook }: { hook: Hook }) {
  const isExact = useDisplayMode() === 'accessible';
  const row = hook.rows.find((r) => r.current);
  if (!row) return <p className="empty">{NO_GAPS}</p>;
  const [near, ceiling] = [stakeTotal(row.nearMisses), stakeTotal(row.ceiling)];
  return (
    <p>
      {formatMinutes(row.minutes)} before cold: {row.perDay.toFixed(1)} notifies a day, near misses at most <Statement {...priced(near)} more />
      {unpricedTokens(near, isExact)}, ceiling <Statement {...priced(ceiling)} more />
      {unpricedTokens(ceiling, isExact)}
    </p>
  );
}

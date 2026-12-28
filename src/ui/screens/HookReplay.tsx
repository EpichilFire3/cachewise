import type { HookReplay as Hook, HookRow, Stake } from '../../core/hook';
import { Statement, TokenCell } from '../components/Figure';
import { Tip } from '../components/Tip';
import { useDisplayMode } from '../lib/displayMode';
import { formatMinutes } from '../lib/format';
import { countOf, figureTip, formatDuration, fullDifference, priced, shortDifference, unpricedTokens, type CostTotal } from '../../core/wording';

const NO_GAPS = 'There are no away gaps to replay. An away gap ends when you send a prompt after a reply that ended the turn, so they appear as sessions are used.';
const MOST_SAVED = 'the most the hook could have saved: no log records why a person came back';

const stakeTotal = (stake: Stake): CostTotal => ({ cost: stake.money, tokens: stake.tokens, pricedTokens: stake.pricedTokens });

/** Whether the panel prints a dollar figure: a stake of no away gaps is $0.00 even where no request has a price. */
export const hasHookDollars = (hook: Hook): boolean => hook.rows.some((row) => [row.nearMisses, row.ceiling].some((stake) => priced(stakeTotal(stake)).cost !== null));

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

const BACK_IN_TIME = 'Back in time anyway';
const NEVER_RESUMED = 'Never resumed';
// The stacked table hides its header row, so these also label the cells and carry the unit there.
const NEAR_MISSES = 'Near misses (tokens, estimated cost)';
const CEILING = 'Ceiling (tokens, estimated cost)';

/**
 * One cell holding a stake's count, its tokens and its dollars (Behaviour 21). A row has one trigger: the ceiling's cost, the
 * stake that holds the near misses, so its cell alone has the tooltip (`isTrigger`).
 */
function StakeCell({ stake, label, isTrigger = false }: { stake: Stake; label: string; isTrigger?: boolean }) {
  const isExact = useDisplayMode() === 'accessible';
  const { cost } = priced(stakeTotal(stake));
  const difference = cost && { tokens: 0, cost };
  const dollars = difference && (isExact ? fullDifference(difference) : shortDifference(difference));
  return (
    <td className="num stake" data-label={label}>
      <span>
        {countOf(stake.count, 'away gap')}, <TokenCell n={stake.tokens} />
        <span className="stake-cost">{dollars === null ? <span className="warn">no price</span> : isTrigger ? <Tip tip={figureTip(stake.tokens, cost, true)} full={dollars}>{dollars}</Tip> : dollars}</span>
      </span>
    </td>
  );
}

function Row({ row }: { row: HookRow }) {
  return (
    <tr aria-current={row.current ? 'true' : undefined}>
      <td className="num" data-label="Minutes before cold">
        {row.minutes}
        {row.current && ' (current)'}
      </td>
      <td className="num" data-label="Notifies">
        {row.notifies}
      </td>
      <td className="num" data-label="Notifies a day">
        {row.perDay.toFixed(1)}
      </td>
      <StakeCell stake={row.nearMisses} label={NEAR_MISSES} />
      <StakeCell stake={row.ceiling} label={CEILING} isTrigger />
      <td className="num" data-label={BACK_IN_TIME}>
        {row.backInTime}
      </td>
      <td className="num" data-label={NEVER_RESUMED}>
        {row.neverResumed}
      </td>
    </tr>
  );
}

/** The panel's first sentence: what the current timing would have sent over how many days, and the most it could have saved (Behaviour 20). */
function Opening({ hook }: { hook: Hook }) {
  const isExact = useDisplayMode() === 'accessible';
  const row = hook.rows.find((r) => r.current);
  if (!row) return null;
  const ceiling = stakeTotal(row.ceiling);
  return (
    <p>
      At your current timing, {formatMinutes(row.minutes)} before cold, cachewise would have sent {countOf(row.notifies, 'notification')} over {formatDuration(hook.inputs.days * 24 * 60 * 60 * 1000)}. The most they could have saved is{' '}
      <Statement {...priced(ceiling)} />
      {unpricedTokens(ceiling, isExact)}: no log says why you came back.
    </p>
  );
}

/** The end of the Replay screen: what each timing of the notify hook would have interrupted and could have saved (Behaviour 9). */
export function HookReplay({ hook }: { hook: Hook }) {
  return (
    <section className="panel">
      <h2>Notify before cold</h2>
      {hook.gaps === 0 ? (
        <p className="empty">{NO_GAPS}</p>
      ) : (
        <>
          <Opening hook={hook} />
          <p>
            Every away gap of the loaded history, busy ones included, under each timing of the hook. Near-miss and ceiling tokens and costs are {MOST_SAVED}.
          </p>
          <table className="stacked">
            <thead>
              <tr>
                <th className="num">Minutes before cold</th>
                <th className="num">Notifies</th>
                <th className="num">Notifies a day</th>
                <th>{NEAR_MISSES}</th>
                <th>{CEILING}</th>
                <th className="num">{BACK_IN_TIME}</th>
                <th className="num">{NEVER_RESUMED}</th>
              </tr>
            </thead>
            <tbody>
              {hook.rows.map((row) => (
                <Row key={row.minutes} row={row} />
              ))}
            </tbody>
          </table>
          {hook.unpricedGaps > 0 && (
            <p className="warn">
              {hook.unpricedGaps} {hook.unpricedGaps === 1 ? 'away gap has' : 'away gaps have'} no price and {hook.unpricedGaps === 1 ? 'is' : 'are'} left out of the money
            </p>
          )}
        </>
      )}
    </section>
  );
}

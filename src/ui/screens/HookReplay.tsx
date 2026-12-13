import type { HookReplay as Hook, HookRow, Stake } from '../../core/hook';
import { Tip } from '../components/Tip';
import { formatCompactTokens, formatMoney, formatTokens } from '../lib/format';

const NO_GAPS = 'There are no away gaps to replay.';
const MOST_SAVED = 'the most the hook could have saved: no log records why a person came back';

/** The one line Settings shows under the hook's timing, from the row of the current M (Behaviour 10). */
export function HookLine({ hook }: { hook: Hook }) {
  const row = hook.rows.find((r) => r.current);
  if (!row) return <p className="empty">{NO_GAPS}</p>;
  return (
    <p>
      <Tip tip={`the hook replay's row for ${row.minutes} minutes: every away gap of the loaded history, ${MOST_SAVED}`}>
        {row.minutes} minutes before cold: {row.perDay.toFixed(1)} notifies a day, up to {formatMoney(row.nearMisses.money, 2)} in near misses (
        {formatCompactTokens(row.nearMisses.tokens)}), ceiling {formatMoney(row.ceiling.money, 2)}
      </Tip>
    </p>
  );
}

function StakeCells({ stake, what }: { stake: Stake; what: string }) {
  return (
    <>
      <td className="num">{stake.count}</td>
      <td className="num">
        <Tip tip={`${what}: ${MOST_SAVED}; an away gap whose last request has no price is left out of the money`}>{formatMoney(stake.money, 2)}</Tip>
      </td>
      <td className="num">
        <Tip tip={`${what}: the input tokens of the last request before each return`}>{formatTokens(stake.tokens)}</Tip>
      </td>
    </>
  );
}

function Row({ row }: { row: HookRow }) {
  return (
    <tr aria-current={row.current ? 'true' : undefined}>
      <td className="num">
        {row.minutes}
        {row.current && ' (current)'}
      </td>
      <td className="num">{row.notifies}</td>
      <td className="num">{row.perDay.toFixed(1)}</td>
      <StakeCells stake={row.nearMisses} what="near misses" />
      <StakeCells stake={row.ceiling} what="ceiling: near misses and later returns" />
      <td className="num">{row.backInTime}</td>
      <td className="num">{row.neverResumed}</td>
    </tr>
  );
}

/** The end of the Replay screen: what each timing of the notify hook would have interrupted and could have saved (Behaviour 9). */
export function HookReplay({ hook }: { hook: Hook }) {
  return (
    <>
      <h2>Notify before cold</h2>
      {hook.gaps === 0 ? (
        <p className="empty">{NO_GAPS}</p>
      ) : (
        <>
          <p>
            Every away gap of the loaded history, busy ones included, under each timing of the hook. Near-miss and ceiling money and tokens are{' '}
            {MOST_SAVED}.
          </p>
          <table>
            <thead>
              <tr>
                <th rowSpan={2} className="num">
                  Minutes before cold
                </th>
                <th colSpan={2}>Notifies</th>
                <th colSpan={3}>Near misses</th>
                <th colSpan={3}>Ceiling</th>
                <th rowSpan={2} className="num">
                  <Tip tip="the person came back before the cache went cold">Back in time anyway</Tip>
                </th>
                <th rowSpan={2} className="num">
                  <Tip tip="no human prompt by the end of the log">Never resumed</Tip>
                </th>
              </tr>
              <tr>
                <th className="num">Total</th>
                <th className="num">A day</th>
                <th className="num">Count</th>
                <th className="num">Money</th>
                <th className="num">Tokens</th>
                <th className="num">Count</th>
                <th className="num">Money</th>
                <th className="num">Tokens</th>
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
              <Tip tip="away gaps whose last request before the return has a model with no price-file entry: counted, and left out of the money">{hook.unpricedGaps}</Tip>{' '}
              away gaps have no price and are left out of the money
            </p>
          )}
        </>
      )}
    </>
  );
}

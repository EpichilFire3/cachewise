import type { HookInputs, HookReplay as Hook, HookRow, Stake } from '../../core/hook';
import { Tip } from '../components/Tip';
import { TipRow } from '../components/TipRow';
import { WorkingList } from '../components/WorkingList';
import { useDisplayMode } from '../lib/displayMode';
import type { Working } from '../lib/workingStore';
import { formatMinuteCount, formatTokens, priceTip } from '../lib/format';
import { totalStatement, unpricedTokens, type CostTotal } from '../../core/wording';

const NO_GAPS = 'There are no away gaps to replay. An away gap ends when you send a prompt after a reply that ended the turn, so they appear as sessions are used.';
const MOST_SAVED = 'the most the hook could have saved: no log records why a person came back';

const stakeTotal = (stake: Stake): CostTotal => ({ cost: stake.money, tokens: stake.tokens, pricedTokens: stake.pricedTokens });

/** The one line Settings shows under the hook's timing, from the row of the current M (Behaviour 10). */
export function HookLine({ hook }: { hook: Hook }) {
  const row = hook.rows.find((r) => r.current);
  if (!row) return <p className="empty">{NO_GAPS}</p>;
  const [near, ceiling] = [stakeTotal(row.nearMisses), stakeTotal(row.ceiling)];
  // Near misses with nothing priced state no dollars, so "at API prices" is first met in the ceiling (Behaviour 7).
  const ceilingForm = near.pricedTokens === 0 && near.tokens > 0 ? 'full' : 'plain';
  return (
    <p>
      <Tip tip={`the hook replay's row for ${formatMinuteCount(row.minutes)}: every away gap of the loaded history, ${MOST_SAVED}`}>
        {formatMinuteCount(row.minutes)} before cold: {row.perDay.toFixed(1)} notifies a day, near misses at most{' '}
        {totalStatement(near, { form: 'full', more: true, decimals: 2 })}
        {unpricedTokens(near)}, ceiling {totalStatement(ceiling, { form: ceilingForm, more: true, decimals: 2 })}
        {unpricedTokens(ceiling)}
      </Tip>
    </p>
  );
}

const BACK_IN_TIME: Working = { figure: 'Back in time anyway', tip: 'the person came back before the cache went cold' };
const NEVER_RESUMED: Working = { figure: 'Never resumed', tip: 'no human prompt by the end of the log' };

const count = (n: number): string => n.toLocaleString('en-US');

/** The price lines of a money hover: the rates and multipliers the figure used, with the price file's checked date. */
const priceLines = (inputs: HookInputs): string[] =>
  Object.entries(inputs.prices).map(([model, price]) => priceTip(model, price));

function StakeCells({ stake, what, inputs }: { stake: Stake; what: string; inputs: HookInputs }) {
  const money = [
    `${what}: ${MOST_SAVED}; an away gap whose last request has no price is left out of the money`,
    `each gap: the last request's input tokens written cold on its window (5-minute or 1-hour write multiplier) less the same tokens read warm (read multiplier)`,
    ...priceLines(inputs),
  ];
  return (
    <>
      <td className="num">
        <Tip tip={`${what}: ${count(stake.count)} away gaps`}>{stake.count}</Tip>
      </td>
      <td className="num">
        <Tip tip={`${what}: the input tokens (uncached input, cache reads and cache writes) of the last request before each return, ${count(stake.tokens)} in all`}>
          {formatTokens(stake.tokens)}
        </Tip>
      </td>
      <td className="num">
        <Tip tip={money.join('\n')}>{totalStatement(stakeTotal(stake), { form: 'short', more: true, decimals: 2 })}</Tip>
      </td>
    </>
  );
}

function Row({ row, inputs }: { row: HookRow; inputs: HookInputs }) {
  const days = `${inputs.days.toFixed(1)} days: first to last request of the loaded history, at least one day`;
  return (
    <TipRow cols={11} aria-current={row.current ? 'true' : undefined}>
      <td className="num">
        {row.minutes}
        {row.current && ' (current)'}
      </td>
      <td className="num">
        <Tip tip={`away gaps in which the hook would notify at ${formatMinuteCount(row.minutes)} before cold: ${count(row.notifies)}`}>{row.notifies}</Tip>
      </td>
      <td className="num">
        <Tip tip={`${count(row.notifies)} notifies over ${days}`}>{row.perDay.toFixed(1)}</Tip>
      </td>
      <StakeCells stake={row.nearMisses} what="near misses" inputs={inputs} />
      <StakeCells stake={row.ceiling} what="ceiling: near misses and later returns" inputs={inputs} />
      <td className="num">
        <Tip tip={`notifies after which the person came back before the cache went cold: ${count(row.backInTime)}`}>{row.backInTime}</Tip>
      </td>
      <td className="num">
        <Tip tip={`notifies with no human prompt after them by the end of the log: ${count(row.neverResumed)}`}>{row.neverResumed}</Tip>
      </td>
    </TipRow>
  );
}

/** The end of the Replay screen: what each timing of the notify hook would have interrupted and could have saved (Behaviour 9). */
export function HookReplay({ hook }: { hook: Hook }) {
  const isAccessible = useDisplayMode() === 'accessible';
  return (
    <section className="panel">
      <h2>Notify before cold</h2>
      {hook.gaps === 0 ? (
        <p className="empty">{NO_GAPS}</p>
      ) : (
        <>
          <p>
            Every away gap of the loaded history, busy ones included, under each timing of the hook. Near-miss and ceiling tokens and costs are{' '}
            {MOST_SAVED}.
          </p>
          <div className="scroll">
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
                    {isAccessible ? BACK_IN_TIME.figure : <Tip tip={BACK_IN_TIME.tip}>{BACK_IN_TIME.figure}</Tip>}
                  </th>
                  <th rowSpan={2} className="num">
                    {isAccessible ? NEVER_RESUMED.figure : <Tip tip={NEVER_RESUMED.tip}>{NEVER_RESUMED.figure}</Tip>}
                  </th>
                </tr>
                <tr>
                  <th className="num">Total</th>
                  <th className="num">A day</th>
                  <th className="num">Count</th>
                  <th className="num">Tokens</th>
                  <th className="num">Cost at API prices</th>
                  <th className="num">Count</th>
                  <th className="num">Tokens</th>
                  <th className="num">Cost at API prices</th>
                </tr>
              </thead>
              <tbody>
                {hook.rows.map((row) => (
                  <Row key={row.minutes} row={row} inputs={hook.inputs} />
                ))}
              </tbody>
            </table>
          </div>
          {isAccessible && <WorkingList items={[BACK_IN_TIME, NEVER_RESUMED]} />}
          {hook.unpricedGaps > 0 && (
            <p className="warn">
              <Tip tip="away gaps whose last request before the return has a model with no price-file entry: counted, and left out of the money">{hook.unpricedGaps}</Tip>{' '}
              away gaps have no price and are left out of the money
            </p>
          )}
        </>
      )}
    </section>
  );
}

import type { HookInputs, HookReplay as Hook, HookRow, Stake } from '../../core/hook';
import { Sentence } from '../components/Sentence';
import { Tip } from '../components/Tip';
import { TipRow } from '../components/TipRow';
import { WorkingList } from '../components/WorkingList';
import { useDisplayMode } from '../lib/displayMode';
import type { Working } from '../lib/workingStore';
import { formatMinuteCount, formatTokens, priceTip } from '../lib/format';
import { countOf, totalStatement, unpricedTokens, type CostTotal } from '../../core/wording';
import { PlainTermTip } from './ReplaySentences';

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
    <Sentence>
      <Tip tip={`the hook replay's row for ${formatMinuteCount(row.minutes)}: every away gap of the loaded history, ${MOST_SAVED}`}>
        {formatMinuteCount(row.minutes)} before cold: {row.perDay.toFixed(1)} notifies a day, near misses at most{' '}
        {totalStatement(near, { form: 'full', more: true, decimals: 2 })}
        {unpricedTokens(near)}, ceiling {totalStatement(ceiling, { form: ceilingForm, more: true, decimals: 2 })}
        {unpricedTokens(ceiling)}
      </Tip>
    </Sentence>
  );
}

const BACK_IN_TIME: Working = { figure: 'Back in time anyway', tip: 'the person came back before the cache went cold' };
const NEVER_RESUMED: Working = { figure: 'Never resumed', tip: 'no human prompt by the end of the log' };

const count = (n: number): string => n.toLocaleString('en-US');

/** The price lines of a money hover: the rates and multipliers the figure used, with the price file's checked date. */
const priceLines = (inputs: HookInputs): string[] =>
  Object.entries(inputs.prices).map(([model, price]) => priceTip(model, price));

/** One cell holding a stake's count, its tokens and its cost (Behaviour 21). */
function StakeCell({ stake, what, label, inputs }: { stake: Stake; what: string; label: string; inputs: HookInputs }) {
  const money = [
    `${what}: ${MOST_SAVED}; an away gap whose last request has no price is left out of the money`,
    `each gap: the last request's input tokens written cold on its window (5-minute or 1-hour write multiplier) less the same tokens read warm (read multiplier)`,
    ...priceLines(inputs),
  ];
  return (
    <td className="num stake" data-label={label}>
      <span>
        <Tip tip={`${what}: ${countOf(stake.count, 'away gap')}`}>{countOf(stake.count, 'away gap')}</Tip>,{' '}
        <Tip tip={`${what}: the input tokens (uncached input, cache reads and cache writes) of the last request before each return, ${count(stake.tokens)} in all`}>
          {formatTokens(stake.tokens)}
        </Tip>
        <span className="stake-cost">
          <Tip tip={money.join('\n')}>{totalStatement(stakeTotal(stake), { form: 'short', more: true, decimals: 2 })}</Tip>
        </span>
      </span>
    </td>
  );
}

function Row({ row, inputs }: { row: HookRow; inputs: HookInputs }) {
  const days = `${inputs.days.toFixed(1)} days: first to last request of the loaded history, at least one day`;
  return (
    <TipRow cols={7} aria-current={row.current ? 'true' : undefined}>
      <td className="num" data-label="Minutes before cold">
        {row.minutes}
        {row.current && ' (current)'}
      </td>
      <td className="num" data-label="Notifies">
        <Tip tip={`away gaps in which the hook would notify at ${formatMinuteCount(row.minutes)} before cold: ${count(row.notifies)}`}>{row.notifies}</Tip>
      </td>
      <td className="num" data-label="Notifies a day">
        <Tip tip={`${count(row.notifies)} notifies over ${days}`}>{row.perDay.toFixed(1)}</Tip>
      </td>
      <StakeCell stake={row.nearMisses} what="near misses" label="Near misses" inputs={inputs} />
      <StakeCell stake={row.ceiling} what="ceiling: near misses and later returns" label="Ceiling" inputs={inputs} />
      <td className="num" data-label={BACK_IN_TIME.figure}>
        <Tip tip={`notifies after which the person came back before the cache went cold: ${count(row.backInTime)}`}>{row.backInTime}</Tip>
      </td>
      <td className="num" data-label={NEVER_RESUMED.figure}>
        <Tip tip={`notifies with no human prompt after them by the end of the log: ${count(row.neverResumed)}`}>{row.neverResumed}</Tip>
      </td>
    </TipRow>
  );
}

/** The panel's first sentence: what the current timing would have sent over how many days, and the most it could have saved (Behaviour 20). */
function Opening({ hook }: { hook: Hook }) {
  const row = hook.rows.find((r) => r.current);
  if (!row) return null;
  const days = Number(hook.inputs.days.toFixed(1));
  const ceiling = stakeTotal(row.ceiling);
  return (
    <Sentence>
      At your current timing,{' '}
      <Tip tip="the hook's setting, in Settings: how long before the cache goes cold it notifies">{formatMinuteCount(row.minutes)}</Tip> before cold, cachewise would have sent{' '}
      <Tip tip={`away gaps in which the hook would notify at ${formatMinuteCount(row.minutes)} before cold: ${count(row.notifies)}`}>{countOf(row.notifies, 'notification')}</Tip> over{' '}
      <Tip tip="first to last request of the loaded history, at least one day">{countOf(days, 'day')}</Tip>. The most they could have saved is{' '}
      <PlainTermTip
        tip={`ceiling: near misses and later returns, ${MOST_SAVED}; each gap: the last request's input tokens written cold less the same tokens read warm\n${priceLines(hook.inputs).join('\n')}`}
        figure={totalStatement(ceiling, { form: 'full', decimals: 2 })}
        plain={totalStatement(ceiling, { decimals: 2 })}
      />
      {unpricedTokens(ceiling)}: no log says why you came back.
    </Sentence>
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
          <Opening hook={hook} />
          <p>
            Every away gap of the loaded history, busy ones included, under each timing of the hook. Near-miss and ceiling tokens and costs are{' '}
            {MOST_SAVED}.
          </p>
          <table className="stacked">
            <thead>
              <tr>
                <th className="num">Minutes before cold</th>
                <th className="num">Notifies</th>
                <th className="num">Notifies a day</th>
                <th>Near misses</th>
                <th>Ceiling</th>
                <th className="num">{isAccessible ? BACK_IN_TIME.figure : <Tip tip={BACK_IN_TIME.tip}>{BACK_IN_TIME.figure}</Tip>}</th>
                <th className="num">{isAccessible ? NEVER_RESUMED.figure : <Tip tip={NEVER_RESUMED.tip}>{NEVER_RESUMED.figure}</Tip>}</th>
              </tr>
            </thead>
            <tbody>
              {hook.rows.map((row) => (
                <Row key={row.minutes} row={row} inputs={hook.inputs} />
              ))}
            </tbody>
          </table>
          {isAccessible && <WorkingList items={[BACK_IN_TIME, NEVER_RESUMED]} />}
          {hook.unpricedGaps > 0 && (
            <Sentence className="warn">
              <Tip tip="away gaps whose last request before the return has a model with no price-file entry: counted, and left out of the money">{hook.unpricedGaps}</Tip>{' '}
              {hook.unpricedGaps === 1 ? 'away gap has' : 'away gaps have'} no price and {hook.unpricedGaps === 1 ? 'is' : 'are'} left out of the money
            </Sentence>
          )}
        </>
      )}
    </section>
  );
}

import { MIN_HISTORY } from '../../core/keepWarm';
import { TipRow } from '../components/TipRow';
import { useReplay } from '../api/history';
import { NoLogs } from '../components/NoLogs';
import { Column } from '../components/Column';
import { Cue } from '../components/Cue';
import { Tip } from '../components/Tip';
import type { ReplayResult } from '../../core/replay';
import { tokenTotal, type CostInputs } from '../../core/sessions';
import { costTip, formatTokens, tokensTip } from '../lib/format';
import { costTotal, formatCompactTokens, totalStatement, usd } from '../../core/wording';
import { routeFragment } from '../lib/route';
import { HookReplay } from './HookReplay';
import { BreakEvenChart, CumulativeChart, HistogramChart, NextPingChart } from './ReplayCharts';

/** The tokens a request or ping wrote to the cache, among the ones its dollars price (Behaviour 18). */
const writtenTokens = ({ pricedTokens: t }: CostInputs): number => t.write5m + t.write1h + t.writeUnsplit;

type Priced = Pick<ReplayResult['policies'][number], 'total' | 'inputs'>;

/** What a policy writes and costs against what was paid, the icon following the dollars: more in warn red with an up arrow, less in the foreground colour with a down arrow (Behaviour 17, 18). */
function Delta({ row, actual }: { row: Priced; actual: Priced | undefined }) {
  const tokens = writtenTokens(row.inputs) - (actual ? writtenTokens(actual.inputs) : 0);
  const diff = row.total.point - (actual?.total.point ?? 0);
  return (
    <>
      {diff !== 0 && <Cue kind={diff < 0 ? 'less' : 'more'} />} {tokens === 0 ? '' : tokens < 0 ? '-' : '+'}
      {formatCompactTokens(Math.abs(tokens))} written, {diff < 0 ? '-' : '+'}
      {usd(Math.abs(diff))}
    </>
  );
}

/** One side of "Against actual", for its popover: the tokens it wrote to the cache beside the row's total cost (all of it, not only the writes). */
const sideTip = (label: string, row: Priced | undefined): string => `${label}: ${formatTokens(row ? writtenTokens(row.inputs) : 0)} written, ${usd(row?.total.point ?? 0)}`;

/** A cost cell of the Totals table: the priced tokens and the dollars, short (Behaviour 8). */
const costCell = (cost: Priced['total'], inputs: CostInputs): string => totalStatement(costTotal(cost, inputs), { form: 'short' });

export function Replay() {
  const { data, isPending, error } = useReplay();

  if (isPending) return <Column title="Replay"><section className="panel"><p role="status">Loading replay...</p></section></Column>;
  if (error) return <Column title="Replay"><section className="panel"><p role="alert">Could not load the replay: {error.message}</p></section></Column>;
  if (!data.found) return <Column title="Replay"><section className="panel"><NoLogs logDir={data.logDir} /></section></Column>;

  const { replay } = data;
  const { charts } = replay;
  const actual = replay.policies.find((p) => p.id === 'actual');
  const unpriced = replay.noCaching.inputs.unpriced;

  return (
    <Column title="Replay">
      <section className="panel">
        <p>Every cache timeline in the loaded history, priced as if each policy had been in force.</p>
      </section>
      <section className="panel">
        <h2>Cumulative cost at API prices</h2>
        <CumulativeChart replay={replay} />
      </section>
      <section className="panel">
        <h2>Totals</h2>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Policy</th>
                <th className="num">Tokens</th>
                <th className="num">Cost at API prices</th>
                <th className="num">Against actual</th>
                <th className="num">Pings</th>
              </tr>
            </thead>
            <tbody>
              {replay.policies.map((p) => {
                return (
                  <TipRow cols={5} key={p.id}>
                    <td>{p.label}</td>
                    <td className="num">
                      <Tip tip={`as ${p.label} re-prices them${p.pings > 0 ? ', pings included' : ''}: ${tokensTip(p.inputs.tokens)}`}>{formatTokens(tokenTotal(p.inputs.tokens))}</Tip>
                    </td>
                    <td className="num">
                      <Tip tip={costTip(`${p.label}: requests re-priced under the policy${p.pings > 0 ? ', plus its pings' : ''}`, p.inputs)}>{costCell(p.total, p.inputs)}</Tip>
                    </td>
                    <td className="num">
                      <Tip tip={`${sideTip(p.label, p)}; ${sideTip('actual', actual)}; point figures`}>{p.id === 'actual' ? '-' : <Delta row={p} actual={actual} />}</Tip>
                    </td>
                    <td className="num">
                      <Tip tip="pings sent in request gaps longer than 5 minutes, never after a timeline's last request">{p.pings}</Tip>
                    </td>
                  </TipRow>
                );
              })}
              {replay.settings.map((row) => {
                return (
                  <TipRow cols={5} key={row.id}>
                    <td>
                      {row.label}
                      <br />
                      <small>
                        Claude Code setting <code>{row.setting}</code>
                        {row.covers && `, covering ${row.covers}`}; Claude Code {row.minVersion} or later
                      </small>
                    </td>
                    <td className="num">
                      <Tip tip={`as ${row.label} re-prices them: ${tokensTip(row.inputs.tokens)}`}>{formatTokens(tokenTotal(row.inputs.tokens))}</Tip>
                    </td>
                    <td className="num">
                      <Tip tip={costTip(`${row.label}: the timelines it covers re-priced on the 1-hour window, the rest as they were`, row.inputs)}>{costCell(row.total, row.inputs)}</Tip>
                    </td>
                    <td className="num">
                      <Tip tip={`${sideTip(row.label, row)}; ${sideTip('actual', actual)}; point figures`}>
                        <Delta row={row} actual={actual} />
                      </Tip>
                    </td>
                    <td className="num">-</td>
                  </TipRow>
                );
              })}
              <TipRow cols={5}>
                <td>No caching (reference line, not a policy)</td>
                <td className="num">
                  <Tip tip={`every prompt token as uncached input: ${tokensTip(replay.noCaching.inputs.tokens)}`}>{formatTokens(tokenTotal(replay.noCaching.inputs.tokens))}</Tip>
                </td>
                <td className="num">
                  <Tip tip={costTip('every prompt token (uncached input, reads and writes) priced as uncached input', replay.noCaching.inputs)}>
                    {costCell(replay.noCaching.total, replay.noCaching.inputs)}
                  </Tip>
                </td>
                <td />
                <td />
              </TipRow>
            </tbody>
          </table>
        </div>
        {unpriced > 0 && (
          <p className="warn">
            <Tip tip="requests whose model has no price-file entry, left out of every total">{unpriced}</Tip> requests have no price and are left out
          </p>
        )}
      </section>
      <section className="panel">
        <h2>Away gaps</h2>
        <HistogramChart charts={charts} />
      </section>
      <section className="panel">
        <h2>Break-even</h2>
        {charts.median ? (
          <>
            <p>
              Cost of one gap at API prices, at the median prefix of the history,{' '}
              <Tip tip={`the middle prefix (reads plus writes) of every priced request in the loaded history, from ${charts.median.model}`}>{formatTokens(charts.median.tokens)}</Tip>.
              Ticks on the axis are your non-busy away gaps
              {charts.awayBeyondRange > 0 && (
                <>
                  {' '}
                  (<Tip tip="non-busy away gaps longer than 8 hours, off the axis">{charts.awayBeyondRange}</Tip> longer than 8 hours are off it)
                </>
              )}
              .
            </p>
            <BreakEvenChart charts={charts} median={charts.median} />
          </>
        ) : (
          <p className="empty">No priced request in the history, so there is no prefix to price. Settings lists the models that have a price; requests on other models are left out.</p>
        )}
      </section>
      {charts.median && (
        <section className="panel">
          <h2>Value of the next ping at API prices</h2>
          {charts.nextPing.length > 0 ? (
            <NextPingChart charts={charts} median={charts.median} />
          ) : (
            <p className="empty">
              Fewer than {MIN_HISTORY} non-busy away gaps (<Tip tip="closed non-busy away gaps in the loaded history">{charts.nonBusyCount}</Tip>): smart keep-warm sends no pings. It needs that many to judge how long you stay away, and they build up as you use Claude Code; the{' '}
              <a href={routeFragment({ name: 'guide', section: 'how' })}>Guide</a> explains how a ping is judged.
            </p>
          )}
        </section>
      )}
      <HookReplay hook={data.hook} />
    </Column>
  );
}

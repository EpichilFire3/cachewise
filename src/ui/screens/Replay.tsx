import { MIN_HISTORY } from '../../core/keepWarm';
import { useReplay } from '../api/history';
import { NoLogs } from '../components/NoLogs';
import { Column } from '../components/Column';
import { Cue } from '../components/Cue';
import { CostCell, TokenCell } from '../components/Figure';
import { CostsNote } from '../components/CostsNote';
import { tokenTotal, type CostInputs } from '../../core/sessions';
import { costTotal, difference, fullDifference, priced, shortDifference, type Priced } from '../../core/wording';
import { useDisplayMode } from '../lib/displayMode';
import { routeFragment } from '../lib/route';
import { hasHookDollars, HookReplay } from './HookReplay';
import { CumulativeChart, NextPingChart, OutlastChart, PolicyBarsChart, ZoneList, ZonesChart } from './ReplayCharts';
import { BuildUpSentence, CheapestSentence, NoCachingSentence, OutlastSentence, PingWorthSentence, ReplayVerdict, ZonesNote, ZonesSentence } from './ReplaySentences';

/** What a policy writes and costs against what was paid, the icon following the dollars: more in warn red with an up arrow, less in the foreground colour with a down arrow (Behaviour 17, 18); nothing to compare when no request has a price. */
function Delta({ row, actual }: { row: Priced; actual: Priced | undefined }) {
  const diff = difference(row, actual);
  const isExact = useDisplayMode() === 'accessible';
  if (!priced(costTotal(row.total, row.inputs)).cost) return <>-</>;
  return (
    <>
      {diff.cost.point !== 0 && <Cue kind={diff.cost.point < 0 ? 'less' : 'more'} />} {isExact ? fullDifference(diff) : shortDifference(diff)}
    </>
  );
}

/** A cost cell of the Totals table (Behaviour 8). */
function RowCost({ total, inputs }: { total: Priced['total']; inputs: CostInputs }) {
  return <CostCell tokens={tokenTotal(inputs.tokens)} cost={priced(costTotal(total, inputs)).cost} />;
}

export function Replay() {
  const { data, isPending, error } = useReplay();

  if (isPending) return <Column title="What-if"><section className="panel"><p role="status">Loading replay...</p></section></Column>;
  if (error) return <Column title="What-if"><section className="panel"><p role="alert">Could not load the replay: {error.message}</p></section></Column>;
  if (!data.found) return <Column title="What-if"><section className="panel"><NoLogs logDir={data.logDir} /></section></Column>;

  const { replay } = data;
  const { charts } = replay;
  const actual = replay.policies.find((p) => p.id === 'actual');
  const unpriced = replay.noCaching.inputs.unpriced;
  const isPriced = replay.noCaching.inputs.priced > 0;

  return (
    <Column title="What-if">
      {/* With no request at all the Totals table still reads <$0.01. */}
      {(isPriced || unpriced === 0 || hasHookDollars(data.hook)) && <CostsNote />}
      <section className="panel">
        <ReplayVerdict replay={replay} />
      </section>
      <section className="panel">
        <h2>Which policy is cheapest?</h2>
        {isPriced ? (
          <>
            <CheapestSentence replay={replay} />
            <PolicyBarsChart replay={replay} />
            <NoCachingSentence replay={replay} />
          </>
        ) : (
          <p className="empty">No priced request in the history, so there is nothing to rank yet.</p>
        )}
        <h3>Totals</h3>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Policy</th>
                <th className="num">Tokens</th>
                <th className="num">Cost</th>
                <th className="num">Against actual (estimate)</th>
                <th className="num">Pings</th>
              </tr>
            </thead>
            <tbody>
              {replay.policies.map((p) => (
                <tr key={p.id}>
                  <td data-label="Policy">{p.label}</td>
                  <td className="num" data-label="Tokens">
                    <TokenCell n={tokenTotal(p.inputs.tokens)} />
                  </td>
                  <td className="num" data-label="Cost">
                    <RowCost total={p.total} inputs={p.inputs} />
                  </td>
                  <td className="num" data-label="Against actual (estimate)">{p.id === 'actual' ? '-' : <Delta row={p} actual={actual} />}</td>
                  <td className="num" data-label="Pings">{p.pings}</td>
                </tr>
              ))}
              {replay.settings.map((row) => (
                <tr key={row.id}>
                  <td data-label="Policy">
                    {row.label}
                    <br />
                    <small>
                      Claude Code setting <code>{row.setting}</code>
                      {row.covers && `, covering ${row.covers}`}; Claude Code {row.minVersion} or later
                    </small>
                  </td>
                  <td className="num" data-label="Tokens">
                    <TokenCell n={tokenTotal(row.inputs.tokens)} />
                  </td>
                  <td className="num" data-label="Cost">
                    <RowCost total={row.total} inputs={row.inputs} />
                  </td>
                  <td className="num" data-label="Against actual (estimate)">
                    <Delta row={row} actual={actual} />
                  </td>
                  <td className="num" data-label="Pings">-</td>
                </tr>
              ))}
              <tr>
                <td data-label="Policy">No caching (reference line, not a policy)</td>
                <td className="num" data-label="Tokens">
                  <TokenCell n={tokenTotal(replay.noCaching.inputs.tokens)} />
                </td>
                <td className="num" data-label="Cost">
                  <RowCost total={replay.noCaching.total} inputs={replay.noCaching.inputs} />
                </td>
                <td />
                <td />
              </tr>
            </tbody>
          </table>
        </div>
        {unpriced > 0 && (
          <p className="warn">
            {unpriced} {unpriced === 1 ? 'request has' : 'requests have'} no price and {unpriced === 1 ? 'is' : 'are'} left out
          </p>
        )}
      </section>
      <section className="panel">
        <h2>What should I do for a gap this long?</h2>
        {charts.median ? (
          <>
            <ZonesSentence charts={charts} />
            <ZonesChart charts={charts} breaks={replay.breaks} median={charts.median} />
            <ZonesNote median={charts.median} />
            <ZoneList charts={charts} median={charts.median} />
          </>
        ) : (
          <p className="empty">No priced request in the history, so there is no conversation to price, and requests on a model with no price in Settings are left out.</p>
        )}
      </section>
      <section className="panel">
        <h2>How often do I outlast the cache?</h2>
        <OutlastSentence breaks={replay.breaks} />
        {replay.breaks.length > 0 && <OutlastChart breaks={replay.breaks} />}
      </section>
      <HookReplay hook={data.hook} />
      <section className="panel">
        <h2>When did the difference build up?</h2>
        {isPriced ? (
          <>
            <BuildUpSentence replay={replay} />
            <CumulativeChart replay={replay} />
          </>
        ) : (
          <p className="empty">No priced request in the history, so there is no difference to build up yet.</p>
        )}
      </section>
      <section className="panel">
        <h2>How long were pings worth sending?</h2>
        {charts.median && charts.nextPing.length > 0 ? (
          <>
            <PingWorthSentence charts={charts} />
            <NextPingChart charts={charts} />
          </>
        ) : charts.median ? (
          <p className="empty">
            Fewer than {MIN_HISTORY} non-busy away gaps ({charts.nonBusyCount}): smart keep-warm sends no pings. It needs that many to judge how long you stay away, and they build up as you use Claude Code; the{' '}
            <a href={routeFragment({ name: 'guide', section: 'how' })}>Guide</a> explains how a ping is judged.
          </p>
        ) : (
          <p className="empty">No priced request in the history, so there is no ping to price yet.</p>
        )}
      </section>
    </Column>
  );
}

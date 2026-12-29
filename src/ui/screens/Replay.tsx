import { useReplay } from '../api/history';
import { BreakBars } from '../components/BreakBars';
import { CodeBlock, SETTINGS_PATH, SETTINGS_PATH_WINDOWS } from '../components/CodeBlock';
import { Column } from '../components/Column';
import { CostsNote } from '../components/CostsNote';
import { Cue } from '../components/Cue';
import { CostCell, Dollars } from '../components/Figure';
import { LeftBehindPanel } from '../components/LeftBehindPanel';
import { NoLogs } from '../components/NoLogs';
import { PolicyBars, type RankedBar } from '../components/PolicyBars';
import { lengthBins } from '../../core/breaks';
import type { ReplayResult } from '../../core/replay';
import { priceWriteOverRead, type MedianPrefix } from '../../core/replayCharts';
import { tokenTotal } from '../../core/sessions';
import { compareOptions, TIE, type Comparison, type Option } from '../../core/verdict';
import { costTotal, countOf, difference, differenceAmount, differenceRange, fullDifference, priced, shortDifference, type Priced } from '../../core/wording';
import { ApiError } from '../lib/api';
import { useDisplayMode } from '../lib/displayMode';

/** The concept's keep-warm scene. */
const KEEP_WARM_SCENE = '#/concept/keep-warm';

/** The first panel's one sentence, and under a winner the setting to copy. */
function Opening({ replay, winner }: { replay: ReplayResult; winner: Comparison['winner'] }) {
  if (!winner) return <p className="verdict">Nothing to change: no other setting saves over {TIE * 100}%.</p>;
  const { option, saved, share } = winner;
  const { breaks, sessions } = replay.counts;
  return (
    <>
      <p className="verdict">
        {option.name} would have saved <Dollars cost={saved} /> ({Math.round(share * 100)}%) {breaks === 0 ? 'with no breaks yet' : `over your ${countOf(breaks, 'break')}`} in {countOf(sessions, 'session')}.
      </p>
      <h2>How to turn on</h2>
      <CodeBlock label="setting" file={SETTINGS_PATH} text={option.setting} windows={{ file: SETTINGS_PATH_WINDOWS, text: option.setting }} />
      <small className="block">
        Claude Code {option.minVersion} or later.{option.covers && ` Helpers are ${option.covers}.`}
      </small>
    </>
  );
}

/** A setting's cost against what was paid, the icon following the dollars. */
function Delta({ row, actual, isPriced }: { row: Priced; actual: Priced | undefined; isPriced: boolean }) {
  const diff = difference(row, actual);
  const isExact = useDisplayMode() === 'accessible';
  if (!isPriced || !priced(costTotal(row.total, row.inputs)).cost) return <span className="warn">no price</span>;
  return (
    <>
      {diff.cost.point !== 0 && <Cue kind={diff.cost.point < 0 ? 'less' : 'more'} />} {isExact ? fullDifference(diff) : shortDifference(diff)}
    </>
  );
}

/** The options as ranked bars and a table, both from the same differences. */
function Options({ options, actual, isPriced }: { options: Option[]; actual: Priced | undefined; isPriced: boolean }) {
  const ranked = options.map((option) => ({ option, diff: difference(option, actual) })).sort((a, b) => a.diff.cost.point - b.diff.cost.point);
  const bars = ranked.map(({ option, diff }): RankedBar => {
    const range = differenceRange(diff);
    return {
      key: option.id,
      name: option.name,
      // A bar is under no column header, so it says it is an estimate itself; nothing either way has no direction to word.
      text: diff.cost.point === 0 ? shortDifference(diff) : differenceAmount(diff),
      value: diff.cost.point,
      // The table is headed "Saving", so a saving is a bare amount and only a costlier option words its direction.
      full: diff.cost.point === 0 && !range ? shortDifference(diff) : differenceAmount(diff, true).replace(/ less$/, ''),
      tip: range ? `${range}.` : '',
    };
  });
  return (
    <>
      {isPriced ? <PolicyBars title="Saving against what you did, by setting" bars={bars} /> : <p className="empty">No priced request in the history, so there is nothing to rank yet.</p>}
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Setting</th>
              <th className="num">Cost</th>
              <th className="num">vs you</th>
            </tr>
          </thead>
          <tbody>
            {ranked.map(({ option }) => (
              <tr key={option.id}>
                <td data-label="Setting">{option.name}</td>
                <td className="num" data-label="Cost">
                  <CostCell tokens={tokenTotal(option.inputs.tokens)} cost={isPriced ? priced(costTotal(option.total, option.inputs)).cost : null} isAlone />
                </td>
                <td className="num" data-label="vs you">
                  <Delta row={option} actual={actual} isPriced={isPriced} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

/** What to do for a break of each length, and what one return then costs the typical conversation. */
function Advice({ median }: { median: MedianPrefix | null }) {
  const costs = median && priceWriteOverRead(median.tokens, '5m', median.price);
  // A return inside either window is a read, at one price; past both, the conversation is written again.
  const rows = [
    { length: 'Under 5 min', action: 'Nothing', cost: costs?.read },
    { length: '5 min to 1 h', action: '1-hour cache', cost: costs?.read },
    { length: 'Over 1 h', action: 'Let it go cold', cost: costs?.write },
  ];
  return (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            <th>Break</th>
            <th>Do this</th>
            <th className="num">Cost per return</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.length}>
              <td data-label="Break">{r.length}</td>
              <td data-label="Do this">{r.action}</td>
              <td className="num" data-label="Cost per return">
                {r.cost ? <Dollars cost={r.cost} /> : <span className="warn">no price</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Replay() {
  const { data, isPending, error } = useReplay();
  const isExact = useDisplayMode() === 'accessible';

  if (isPending) return <Column title="What-if"><section className="panel"><p role="status">Loading What-if...</p></section></Column>;
  // An ApiError's message is the request's path, which names a screen that is gone.
  if (error) return <Column title="What-if"><section className="panel"><p role="alert">Could not load What-if: {error instanceof ApiError ? `the server answered ${error.status}` : error.message}</p></section></Column>;
  if (!data.found) return <Column title="What-if"><section className="panel"><NoLogs logDir={data.logDir} /></section></Column>;

  const { replay } = data;
  const actual = replay.policies.find((p) => p.id === 'actual');
  const { options, winner, pingSaved } = compareOptions(replay);
  const { priced: pricedCount, unpriced } = replay.requests;
  const isPriced = pricedCount > 0;
  const comparison = (
    <>
      <h2>Which setting is cheapest?</h2>
      <Options options={options} actual={actual} isPriced={isPriced} />
      {unpriced > 0 && (
        <p className="warn">
          {unpriced} {unpriced === 1 ? 'request has' : 'requests have'} no price and {unpriced === 1 ? 'is' : 'are'} left out
        </p>
      )}
    </>
  );

  return (
    <Column title="What-if">
      {isPriced && <CostsNote />}
      <section className="panel">{isPriced ? <Opening replay={replay} winner={winner} /> : <p className="verdict">No priced request to compare yet.</p>}</section>
      <section className="panel">
        {isPriced && !winner ? (
          <details open={isExact || undefined}>
            <summary>Show the comparison</summary>
            <div className="details">{comparison}</div>
          </details>
        ) : (
          comparison
        )}
        {isPriced && pingSaved && (
          <p>
            Not available yet: keep-warm pings would have saved <Dollars cost={pingSaved} />. <a href={KEEP_WARM_SCENE}>See the idea</a>
          </p>
        )}
      </section>
      <section className="panel">
        <h2>How long are your breaks?</h2>
        {replay.breaks.length > 0 ? <BreakBars title="Breaks by length" bins={lengthBins(replay.breaks)} /> : <p className="empty">No break has ended yet, so there is nothing to count.</p>}
        <Advice median={replay.median} />
        <small className="block">Cost per return is for your typical conversation.</small>
      </section>
      <LeftBehindPanel leftBehind={replay.leftBehind} />
    </Column>
  );
}

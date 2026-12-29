import type { RewriteTotals } from '../../core/rewrites';
import { causeAdvice, causeName, formatDayTime, priced, unpricedTokens, type CostTotal } from '../../core/wording';
import { useDisplayMode } from '../lib/displayMode';
import { COMPACTION_NOTE } from '../lib/format';
import { routeFragment } from '../lib/route';
import { CostCell, Count, Statement, TokenCell } from './Figure';

/** The re-reads of every loaded session, per cause, over the period the loaded logs cover (Behaviours 15 to 17, Failures 19 and 20). */
export function RewriteTotalsTable({ totals }: { totals: RewriteTotals }) {
  const { causes, period, unpriced, compactionCalls } = totals;
  const isExact = useDisplayMode() === 'accessible';
  const callsTotal: CostTotal = { cost: compactionCalls.cost, tokens: compactionCalls.tokens, pricedTokens: compactionCalls.pricedTokens };
  return (
    <section className="panel">
      <h2>Why the cache was re-read</h2>
      {period && (
        <p>
          From {formatDayTime(period.from)} to {formatDayTime(period.to)}. Claude Code deletes old transcripts, so this period can be shorter than you expect.
        </p>
      )}
      {causes.every((c) => c.count === 0) ? (
        <p>No re-reads in these logs.</p>
      ) : (
        <>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Cause</th>
                  <th className="num">Times</th>
                  <th className="num">Tokens</th>
                  <th className="num">Cost</th>
                  <th>What to do</th>
                </tr>
              </thead>
              <tbody>
                {causes.map((c) => (
                  <tr key={c.cause}>
                    <td data-label="Cause">
                      {causeName(c.cause)}
                      {c.cause === 'compaction' && <small> - {COMPACTION_NOTE}</small>}
                      {c.cause === 'expiry' && (
                        <>
                          {' '}
                          - <a href={routeFragment({ name: 'replay' })}>what other cache windows would have cost, in What-if</a>
                        </>
                      )}
                    </td>
                    <td className="num" data-label="Times">{c.count}</td>
                    <td className="num" data-label="Tokens">
                      <TokenCell n={c.tokens} />
                    </td>
                    <td className="num" data-label="Cost">
                      <CostCell tokens={c.tokens} cost={priced({ cost: c.extra, tokens: c.tokens, pricedTokens: c.pricedTokens }).cost} />
                    </td>
                    <td data-label="What to do">{c.count > 0 ? causeAdvice(c.cause) : '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {unpriced > 0 && <p className="warn">{unpriced} re-reads have no price and add nothing to the cost</p>}
        </>
      )}
      {compactionCalls.count > 0 && (
        <p>
          Compaction calls (estimated): {compactionCalls.count}, {compactionCalls.cold} ran cold, {compactionCalls.auto} started by Claude Code, <Count n={compactionCalls.contextTokens} /> summarised,{' '}
          <Statement {...priced(callsTotal)} />
          {unpricedTokens(callsTotal, isExact)}
          {compactionCalls.unpriced > 0 && <span className="warn"> - {compactionCalls.unpriced} have no price</span>}
        </p>
      )}
    </section>
  );
}

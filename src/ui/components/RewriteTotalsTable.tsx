import type { RewriteTotals } from '../../core/rewrites';
import { causeAdvice, causeName, formatDayTime, priced, unpricedTokens, type CostTotal } from '../../core/wording';
import { useDisplayMode } from '../lib/displayMode';
import { COMPACTION_NOTE } from '../lib/format';
import { routeFragment } from '../lib/route';
import { CostCell, Count, Statement, TokenCell } from './Figure';

/** The rewrites of every loaded session, per rewrite cause, over the period the loaded logs cover (Behaviours 15 to 17, Failures 19 and 20). */
export function RewriteTotalsTable({ totals }: { totals: RewriteTotals }) {
  const { causes, period, unpriced, compactionCalls } = totals;
  const isExact = useDisplayMode() === 'accessible';
  const callsTotal: CostTotal = { cost: compactionCalls.cost, tokens: compactionCalls.tokens, pricedTokens: compactionCalls.pricedTokens };
  return (
    <section className="panel">
      <h2>Rewrites by cause</h2>
      {period && (
        <p>
          From {formatDayTime(period.from)} to {formatDayTime(period.to)}. Claude Code deletes old transcripts, so this period can be shorter than you expect.
        </p>
      )}
      {causes.every((c) => c.count === 0) ? (
        <p>No rewrites in these logs.</p>
      ) : (
        <>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Rewrite cause</th>
                  <th className="num">Rewrites</th>
                  <th className="num">Rewritten tokens</th>
                  <th className="num">Extra cost</th>
                </tr>
              </thead>
              <tbody>
                {causes.map((c) => (
                  <tr key={c.cause}>
                    <td data-label="Rewrite cause">
                      {causeName(c.cause)}
                      {c.count > 0 && <small className="block">{causeAdvice(c.cause)}</small>}
                      {c.cause === 'compaction' && <small> - {COMPACTION_NOTE}</small>}
                      {c.cause === 'expiry' && (
                        <>
                          {' '}
                          - <a href={routeFragment({ name: 'replay' })}>what other cache windows would have cost, in What-if</a>
                        </>
                      )}
                    </td>
                    <td className="num" data-label="Rewrites">{c.count}</td>
                    <td className="num" data-label="Rewritten tokens">
                      <TokenCell n={c.tokens} />
                    </td>
                    <td className="num" data-label="Extra cost">
                      <CostCell tokens={c.tokens} cost={priced({ cost: c.extra, tokens: c.tokens, pricedTokens: c.pricedTokens }).cost} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {unpriced > 0 && <p className="warn">{unpriced} rewrites have no price and add nothing to the extra cost</p>}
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

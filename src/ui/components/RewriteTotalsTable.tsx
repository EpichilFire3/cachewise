import type { RewriteTotals } from '../../core/rewrites';
import { causeAdvice, causeName, formatTime, totalStatement, unpricedTokens, type CostTotal } from '../../core/wording';
import { COMPACTION_NOTE, formatTokens } from '../lib/format';
import { routeFragment } from '../lib/route';
import { Sentence } from './Sentence';
import { Tip } from './Tip';
import { TipRow } from './TipRow';

/** The rewrites of every loaded session, per rewrite cause, over the period the loaded logs cover (Behaviours 15 to 17, Failures 19 and 20). */
export function RewriteTotalsTable({ totals }: { totals: RewriteTotals }) {
  const { causes, period, unpriced, compactionCalls } = totals;
  const callsTotal: CostTotal = { cost: compactionCalls.cost, tokens: compactionCalls.tokens, pricedTokens: compactionCalls.pricedTokens };
  return (
    <section className="panel">
      <h2>Rewrites by cause</h2>
      {period && (
        <p>
          From {formatTime(period.from)} to {formatTime(period.to)}. Claude Code deletes old transcripts, so this period can be shorter than you expect.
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
                  <th className="num">Extra cost at API prices</th>
                </tr>
              </thead>
              <tbody>
                {causes.map((c) => (
                  <TipRow cols={4} key={c.cause}>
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
                    <td className="num" data-label="Rewrites">
                      <Tip tip="requests of every loaded session and its subagent runs that rewrote what the request before them had cached, for this cause">{c.count}</Tip>
                    </td>
                    <td className="num" data-label="Rewritten tokens">
                      <Tip tip="what the request before had cached that the request did not read, summed">{formatTokens(c.tokens)}</Tip>
                    </td>
                    <td className="num" data-label="Extra cost at API prices">
                      <Tip tip="rewritten tokens priced at the cache write price less the cache read price, summed; rewrites with no price add nothing">{totalStatement({ cost: c.extra, tokens: c.tokens, pricedTokens: c.pricedTokens }, { form: 'short' })}</Tip>
                    </td>
                  </TipRow>
                ))}
              </tbody>
            </table>
          </div>
          {unpriced > 0 && (
            <Sentence className="warn">
              <Tip tip="rewrites whose model has no price-file entry: counted with their tokens, with no extra cost">{unpriced}</Tip> rewrites have no price and add nothing to the extra cost
            </Sentence>
          )}
        </>
      )}
      {compactionCalls.count > 0 && (
        <Sentence>
          Compaction calls (estimated): <Tip tip="compactions whose numbers the log records, from every loaded session and subagent run">{compactionCalls.count}</Tip>, {compactionCalls.cold} ran cold,{' '}
          {compactionCalls.auto} started by Claude Code, {formatTokens(compactionCalls.contextTokens)} summarised,{' '}
          <Tip tip="estimated: the log has the sizes of each compaction call and not its usage; these costs are in no total above, and calls with no price add nothing">
            {totalStatement(callsTotal, { form: 'full' })}
          </Tip>
          {unpricedTokens(callsTotal)}
          {compactionCalls.unpriced > 0 && <span className="warn"> - {compactionCalls.unpriced} have no price</span>}
        </Sentence>
      )}
    </section>
  );
}

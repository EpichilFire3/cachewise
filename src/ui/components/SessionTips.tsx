import { costTotal, priced } from '../../core/wording';
import type { SessionSummary } from '../../server/app';
import { CostCell } from './Figure';

/** A session's cost in a table cell, with a warning after it when some requests had no price. */
export function SessionCost({ session: s }: { session: SessionSummary }) {
  const total = costTotal(s.cost, s.inputs);
  return (
    <>
      <CostCell tokens={total.tokens} cost={priced(total).cost} />
      {s.unpriced > 0 && <span className="warn unpriced"> - {s.unpriced} no price</span>}
    </>
  );
}

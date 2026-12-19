import { priceOf, type ModelPrice } from '../../core/pricing';
import type { Rewrite } from '../../core/rewrites';
import { costStatement } from '../../core/wording';
import { rewriteCostTip } from '../lib/format';
import { Tip } from './Tip';

/** `more`: the heading over the cell does not say the figure is a difference between two prices. */
export function ExtraCostCell({ rewrite, prices, model, more = false }: { rewrite: Rewrite; prices: Record<string, ModelPrice>; model: string; more?: boolean }) {
  const text = costStatement(rewrite.tokens, rewrite.extra, { form: 'short', more });
  return <Tip tip={rewriteCostTip(rewrite, priceOf(prices, model))}>{rewrite.extra ? text : <span className="warn">{text}</span>}</Tip>;
}

import { priceOf, type ModelPrice } from '../../core/pricing';
import type { Rewrite } from '../../core/rewrites';
import { formatMoney } from '../../core/wording';
import { rewriteCostTip } from '../lib/format';
import { Tip } from './Tip';

export function ExtraCostCell({ rewrite, prices, model }: { rewrite: Rewrite; prices: Record<string, ModelPrice>; model: string }) {
  return <Tip tip={rewriteCostTip(rewrite, priceOf(prices, model))}>{rewrite.extra ? formatMoney(rewrite.extra) : <span className="warn">no price</span>}</Tip>;
}

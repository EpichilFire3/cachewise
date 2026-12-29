// The figures of every screen, one component for each way a figure is printed: rounded with its tooltip, or in full in Accessible.
import type { Money as Cost } from '../../core/pricing';
import { costStatement, estimate, exactCount, exactTokens, figureTip, formatCount, formatTokens, fullDollars, type StatementOptions } from '../../core/wording';
import { Tip } from './Tip';

/** A cost in prose, "423K tokens (~$1.06)"; `cost` null: the model has no price. */
export function Statement({ tokens, cost, more, penalty, brief }: { tokens: number; cost: Cost | null } & Omit<StatementOptions, 'exact'>) {
  return (
    <Tip tip={figureTip(tokens, cost)} full={costStatement(tokens, cost, { more, penalty, brief, exact: true })}>
      {costStatement(tokens, cost, { more, penalty, brief })}
    </Tip>
  );
}

/** A token count in prose, with its unit. */
export function Count({ n }: { n: number }) {
  return (
    <Tip tip={figureTip(n, null)} full={exactTokens(n)}>
      {formatTokens(n)}
    </Tip>
  );
}

/** A dollar estimate shown alone: its tooltip holds the range only, and a confirmed price has none. */
export function Dollars({ cost }: { cost: Cost }) {
  return (
    <Tip tip={figureTip(null, cost)} full={fullDollars(cost)}>
      {estimate(cost.point)}
    </Tip>
  );
}

/** A table's token cell. The column header names the unit. Where the row has a cost it is plain text, since the row's one trigger is the cost; `isTrigger`: the row has none, so this cell holds the exact count. */
export function TokenCell({ n, isTrigger = false }: { n: number; isTrigger?: boolean }) {
  return (
    <Tip tip={isTrigger ? figureTip(n, null, true) : ''} full={exactCount(n)}>
      {formatCount(n)}
    </Tip>
  );
}

/** A table's cost cell, the row's one trigger: its tooltip holds the row's exact token count and the cost's range. `isAlone`: no Tokens column stands beside it, so Accessible prints the count here. */
export function CostCell({ tokens, cost, isAlone = false }: { tokens: number; cost: Cost | null; isAlone?: boolean }) {
  if (!cost) return <span className="warn">no price</span>;
  return (
    <Tip tip={figureTip(tokens, cost, true)} full={isAlone ? `${exactTokens(tokens)}, ${fullDollars(cost)}` : fullDollars(cost)}>
      {estimate(cost.point)}
    </Tip>
  );
}

/** A table's token cell where the row has no cost, so the count is the row's one trigger. The column header names the unit. */
export function CountCell({ n }: { n: number }) {
  return (
    <Tip tip={figureTip(n, null)} full={exactCount(n)}>
      {formatCount(n)}
    </Tip>
  );
}

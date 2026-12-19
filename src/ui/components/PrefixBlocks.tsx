import type { Money } from '../../core/pricing';
import { PREFIX_TIP, prefixCostTip } from '../lib/format';
import { costStatement } from '../../core/wording';
import { readHeatColour } from '../lib/heat';
import { Blocks, BLOCKS } from './Blocks';
import { Tip } from './Tip';

interface RowProps {
  heading: string;
  tokens: number;
  isRead: boolean;
  /** The share of the window left, which sets the colour of a block read from cache. */
  warmth: number;
  cost: Money;
  /** The model and prices behind the costs, for their hover. */
  inputs: string;
}

function Row({ heading, tokens, isRead, warmth, cost, inputs }: RowProps) {
  const state = isRead ? 'read from cache' : 'written again';
  return (
    <figure className="prefix-row">
      <Blocks kinds={Array.from({ length: BLOCKS }, () => (isRead ? 'read' : 'written'))} heat={isRead ? readHeatColour(warmth) : undefined} label={`${heading}: ${state}`} />
      <figcaption>
        <strong>{heading}</strong>
        <br />
        {state}: <Tip tip={`${PREFIX_TIP}\n${prefixCostTip(tokens, isRead, cost, inputs)}`}>{costStatement(tokens, cost, { form: 'short', decimals: 2 })}</Tip>
      </figcaption>
    </figure>
  );
}

interface PrefixBlocksProps {
  tokens: number;
  isRead: boolean;
  warmth: number;
  cost: Money;
  /** The cost of the same prefix written again. */
  coldCost: Money;
  inputs?: string;
}

/** The prefix as a row of blocks, once as the next message finds it and once cold, side by side. */
export function PrefixBlocks({ tokens, isRead, warmth, cost, coldCost, inputs = '' }: PrefixBlocksProps) {
  return (
    <div className="prefix-pair">
      <Row heading="At the time away" tokens={tokens} isRead={isRead} warmth={warmth} cost={cost} inputs={inputs} />
      <Row heading="Cold, for comparison" tokens={tokens} isRead={false} warmth={0} cost={coldCost} inputs={inputs} />
    </div>
  );
}

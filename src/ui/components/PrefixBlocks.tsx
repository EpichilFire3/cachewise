import type { Money } from '../../core/pricing';
import { formatMoney, formatTokens } from '../lib/format';
import { heatColour } from '../lib/heat';
import { Blocks, BLOCKS } from './Blocks';


interface RowProps {
  heading: string;
  tokens: number;
  isRead: boolean;
  /** The share of the window left, which sets the colour of a block read from cache. */
  warmth: number;
  cost: Money;
}

function Row({ heading, tokens, isRead, warmth, cost }: RowProps) {
  const state = isRead ? 'read from cache' : 'written again';
  return (
    <figure className="prefix-row">
      <Blocks kinds={Array.from({ length: BLOCKS }, () => (isRead ? 'read' : 'written'))} heat={heatColour(isRead ? warmth : 0)} label={`${heading}: ${state}`} />
      <figcaption>
        <strong>{heading}</strong>
        <br />
        {state}: {formatTokens(tokens)}, {formatMoney(cost, 2)}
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
}

/** The prefix as a row of blocks, once as the next message finds it and once cold, side by side. */
export function PrefixBlocks({ tokens, isRead, warmth, cost, coldCost }: PrefixBlocksProps) {
  return (
    <div className="prefix-pair">
      <Row heading="At the time away" tokens={tokens} isRead={isRead} warmth={warmth} cost={cost} />
      <Row heading="Cold, for comparison" tokens={tokens} isRead={false} warmth={0} cost={coldCost} />
    </div>
  );
}

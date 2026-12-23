import { formatTokens, PREFIX_TIP } from '../lib/format';
import { Blocks, BLOCKS } from './Blocks';
import { Tip } from './Tip';
import { WithWorkings } from './WithWorkings';

interface EarlyChangeProps {
  tokens: number;
  /** The position of the changed block, counted from 1; every block after it is rewritten too. */
  changedAt: number;
}

/** The prefix with one early block changed. Hovering or focusing it plays the effect; the state is drawn by the stylesheet alone, so it needs no script and honours reduced motion there. */
export function EarlyChange({ tokens, changedAt }: EarlyChangeProps) {
  const kept = Math.round((tokens * (changedAt - 1)) / BLOCKS);
  const split = `${formatTokens(tokens)} in ${BLOCKS} equal blocks, ${changedAt - 1} before the change`;
  return (
    <figure className="early" tabIndex={0} aria-label="Why the start of the prefix matters: an illustration, shown on hover or focus">
      <Blocks kinds={Array.from({ length: BLOCKS }, (_, i) => (i + 1 < changedAt ? 'kept' : i + 1 === changedAt ? 'changed' : 'after'))} />
      <figcaption>
        <WithWorkings>
          <span className="early-idle">Nothing changed: every block is read from cache, <Tip tip={PREFIX_TIP}>{formatTokens(tokens)}</Tip>.</span>
          <span className="early-played">
            Block {changedAt} changed. Blocks 1 to {changedAt - 1} are still read from cache (<Tip tip={`${split}: ${tokens} x ${changedAt - 1}/${BLOCKS}`}>{formatTokens(kept)}</Tip>). Block {changedAt} and every block after it are new writes (<Tip tip={`${split}: ${tokens} - ${kept}`}>{formatTokens(tokens - kept)}</Tip>).
          </span>
          <br />
          <small>An illustration: the prefix is everything a request sends, the tools and system prompt first, then the conversation, and the logs do not show edits inside it. Hover or focus it to play.</small>
        </WithWorkings>
      </figcaption>
    </figure>
  );
}

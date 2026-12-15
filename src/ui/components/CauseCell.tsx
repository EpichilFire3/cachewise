import type { Rewrite } from '../../core/rewrites';
import { causeLabel, rewriteTip } from '../lib/format';
import { Tip } from './Tip';

/** The rewrite cause with its hover; a compaction says its own call is not in the log (Behaviour 13). */
export function CauseCell({ rewrite }: { rewrite: Rewrite }) {
  return (
    <>
      <Tip tip={rewriteTip(rewrite)}>{causeLabel(rewrite)}</Tip>
      {rewrite.cause === 'compaction' && <small> the compaction's own call is not in the log, so not in the cost; this row is the first request after it</small>}
    </>
  );
}

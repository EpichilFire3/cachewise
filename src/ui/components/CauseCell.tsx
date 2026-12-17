import type { ReactNode } from 'react';
import type { Rewrite } from '../../core/rewrites';
import { causeLabel, COMPACTION_NOTE, rewriteTip } from '../lib/format';
import { Tip } from './Tip';

/** The rewrite cause with its hover; a compaction says its own call is not in the log (Behaviour 13), or what `compaction` says in its place. */
export function CauseCell({ rewrite, compaction = <small> {COMPACTION_NOTE}</small> }: { rewrite: Rewrite; compaction?: ReactNode }) {
  return (
    <>
      <Tip tip={rewriteTip(rewrite)}>{causeLabel(rewrite)}</Tip>
      {rewrite.cause === 'compaction' && compaction}
    </>
  );
}

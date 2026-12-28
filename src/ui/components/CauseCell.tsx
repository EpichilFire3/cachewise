import type { ReactNode } from 'react';
import type { Rewrite } from '../../core/rewrites';
import { causeLabel, COMPACTION_NOTE } from '../lib/format';

/** The rewrite cause; a compaction says its own call is not in the log (Behaviour 13), or what `compaction` says in its place. */
export function CauseCell({ rewrite, compaction = <small> {COMPACTION_NOTE}</small> }: { rewrite: Rewrite; compaction?: ReactNode }) {
  return (
    <>
      {causeLabel(rewrite)}
      {rewrite.cause === 'compaction' && compaction}
    </>
  );
}

import type { ReactNode } from 'react';
import type { CompactionCall } from '../../core/compactionCalls';
import { priceOf, type ModelPrice } from '../../core/pricing';
import type { Rewrite } from '../../core/rewrites';
import { formatMoney } from '../../core/wording';
import { causeLabel, COMPACTION_NOTE, compactionCallTip, formatTokens, rewriteTip } from '../lib/format';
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

/** The estimate of a compaction's own call; no call: the log recorded no numbers for it. */
export function CompactionCallCell({ call, prices }: { call: CompactionCall | undefined; prices: Record<string, ModelPrice> }) {
  if (!call) return <small> the log lacks the detail, so the compaction call's cost is not estimated</small>;
  return (
    <small>
      {' '}
      compaction call: {call.isWarm ? 'warm' : 'cold'}, started by {call.trigger === 'manual' ? 'you' : 'Claude Code'}, {formatTokens(call.contextTokens)} summarised,{' '}
      {formatTokens(call.summaryTokens)} written,{' '}
      <Tip tip={compactionCallTip(call, priceOf(prices, call.model))}>
        {call.cost ? `estimated ${formatMoney(call.cost)}` : <span className="warn">no price</span>}
      </Tip>
    </small>
  );
}

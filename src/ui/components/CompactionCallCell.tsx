import { callTokens, type CompactionCall } from '../../core/compactionCalls';
import { priceOf, type ModelPrice } from '../../core/pricing';
import { costStatement } from '../../core/wording';
import { compactionCallTip, formatTokens } from '../lib/format';
import { Tip } from './Tip';

/** The estimate of a compaction's own call; no call: the log recorded no numbers for it. */
export function CompactionCallCell({ call, prices }: { call: CompactionCall | undefined; prices: Record<string, ModelPrice> }) {
  if (!call) return <small> the log lacks the detail, so the compaction call's cost is not estimated</small>;
  return (
    <small>
      {' '}
      compaction call: {call.isWarm ? 'warm' : 'cold'}, started by {call.trigger === 'manual' ? 'you' : 'Claude Code'}, {formatTokens(call.contextTokens)} summarised,{' '}
      {formatTokens(call.summaryTokens)} written,{' '}
      <Tip tip={compactionCallTip(call, priceOf(prices, call.model))}>
        {call.cost ? `estimated ${costStatement(callTokens(call), call.cost)}` : <span className="warn">{costStatement(callTokens(call), null)}</span>}
      </Tip>
    </small>
  );
}

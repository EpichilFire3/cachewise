import { callTokens, type CompactionCall } from '../../core/compactionCalls';
import { costStatement, exactTokens, formatTokens } from '../../core/wording';
import { useDisplayMode } from '../lib/displayMode';
import { COMPACTION_NOTE } from '../lib/format';

/** The estimate of a compaction's own call; no call: the log recorded no numbers for it. Plain text: the row's one trigger is its Extra cost cell. */
export function CompactionCallCell({ call }: { call: CompactionCall | undefined }) {
  const isExact = useDisplayMode() === 'accessible';
  if (!call) return <small> {COMPACTION_NOTE}; the log lacks the detail to estimate that call</small>;
  const count = isExact ? exactTokens : formatTokens;
  return (
    <small>
      {' '}
      compaction call: {call.isWarm ? 'warm' : 'cold'}, started by {call.trigger === 'manual' ? 'you' : 'Claude Code'}, {count(call.contextTokens)} summarised, {count(call.summaryTokens)} written, estimated{' '}
      <span className={call.cost ? undefined : 'warn'}>
        {costStatement(callTokens(call), call.cost, { exact: isExact })}
      </span>
    </small>
  );
}

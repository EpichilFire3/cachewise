import type { CompactionCall, CompactionCallEntry } from '../../core/compactionCalls';
import type { Rewrite } from '../../core/rewrites';
import type { SessionView, TimelineView } from '../../core/sessions';
import { formatTime } from '../../core/wording';
import { formatTokens, runName } from '../lib/format';
import { CauseCell } from './CauseCell';
import { CompactionCallCell } from './CompactionCallCell';
import { Details, DetailsButton } from './Details';
import { ExtraCostCell } from './ExtraCostCell';

interface RewriteRow {
  ts: number;
  conversation: string;
  model: string;
  /** null: a compaction call with no rewrite to share a row with (no request followed it, or its rewrite was too small to count). */
  rewrite: Rewrite | null;
  call?: CompactionCall;
}

/** The rows of one conversation: each rewrite, with the call of the compaction before it on a compaction's row, and each call left over on a row of its own. */
function rowsOf(conversation: string, timelines: TimelineView[], calls: CompactionCallEntry[]): RewriteRow[] {
  const unshared = [...calls];
  const rewrites = timelines.flatMap((t) =>
    t.requests.flatMap((r): RewriteRow[] => {
      if (!r.rewrite) return [];
      const at = r.rewrite.cause === 'compaction' ? unshared.findIndex((e) => e.requestTs === r.ts) : -1;
      const shared = at >= 0 ? unshared.splice(at, 1)[0] : undefined;
      return [{ ts: r.ts, conversation, model: r.model, rewrite: r.rewrite, call: shared?.call }];
    }),
  );
  return [...rewrites, ...unshared.map((e): RewriteRow => ({ ts: e.ts, conversation, model: e.call.model, rewrite: null, call: e.call }))];
}

/** Every rewrite of the session and its subagent runs and every compaction call, earliest first, whatever the requests tables show. */
function rewriteRows(session: SessionView): RewriteRow[] {
  return [
    ...rowsOf('this session', session.timelines, session.compactionCalls),
    ...session.subagents.flatMap((run) => rowsOf(runName(run.task, session), run.timelines, run.compactionCalls)),
  ].sort((a, b) => a.ts - b.ts);
}

export function Rewrites({ session }: { session: SessionView }) {
  const rows = rewriteRows(session);
  if (rows.length === 0) return <p>No rewrites in this session.</p>;
  return (
    <Details>
      <DetailsButton of="the rewrites" />
      <table>
        <thead>
          <tr>
            <th>Time</th>
            <th>Conversation</th>
            <th>Rewrite cause</th>
            <th className="num">Rewritten tokens</th>
            <th className="num">Extra cost</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={`${row.ts}-${i}`}>
              <td>{formatTime(row.ts)}</td>
              <td>{row.conversation}</td>
              <td>
                {row.rewrite ? (
                  <CauseCell rewrite={row.rewrite} compaction={<CompactionCallCell call={row.call} prices={session.prices} />} />
                ) : (
                  <>
                    compaction
                    <CompactionCallCell call={row.call} prices={session.prices} />
                  </>
                )}
              </td>
              <td className="num">{row.rewrite ? formatTokens(row.rewrite.tokens) : '-'}</td>
              <td className="num">{row.rewrite ? <ExtraCostCell rewrite={row.rewrite} prices={session.prices} model={row.model} /> : '-'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Details>
  );
}

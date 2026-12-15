import type { CompactionCall } from '../../core/compactionCalls';
import type { Rewrite } from '../../core/rewrites';
import type { SessionView, TimelineView } from '../../core/sessions';
import { formatTime } from '../../core/wording';
import { formatTokens, runName } from '../lib/format';
import { CauseCell, CompactionCallCell } from './CauseCell';
import { Details, DetailsButton } from './Details';
import { ExtraCostCell } from './ExtraCostCell';

interface RewriteRow {
  ts: number;
  conversation: string;
  model: string;
  rewrite: Rewrite;
  call?: CompactionCall;
}

/** Every rewrite of the session and its subagent runs, earliest first, whatever the requests tables show. */
function rewriteRows(session: SessionView): RewriteRow[] {
  const rowsOf = (conversation: string, timelines: TimelineView[]): RewriteRow[] =>
    timelines.flatMap((t) => t.requests.flatMap((r) => (r.rewrite ? [{ ts: r.ts, conversation, model: r.model, rewrite: r.rewrite, call: r.compactionCall }] : [])));
  return [
    ...rowsOf('this session', session.timelines),
    ...session.subagents.flatMap((run) => rowsOf(runName(run.task, session), run.timelines)),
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
                <CauseCell rewrite={row.rewrite} compaction={<CompactionCallCell call={row.call} prices={session.prices} />} />
              </td>
              <td className="num">{formatTokens(row.rewrite.tokens)}</td>
              <td className="num">
                <ExtraCostCell rewrite={row.rewrite} prices={session.prices} model={row.model} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Details>
  );
}

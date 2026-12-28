import type { ReactNode } from 'react';
import type { CompactionCall, CompactionCallEntry } from '../../core/compactionCalls';
import type { Rewrite } from '../../core/rewrites';
import type { RequestView, SessionView, TimelineView } from '../../core/sessions';
import { causeAdvice, causeName, formatTime } from '../../core/wording';
import { formatTokens } from '../lib/format';
import { CauseCell } from './CauseCell';
import { CompactionCallCell } from './CompactionCallCell';
import { CopyRewrite } from './CopyRewrite';
import { ExtraCostCell } from './ExtraCostCell';
import { RunName } from './RunName';
import { TipRow } from './TipRow';

interface RewriteRow {
  ts: number;
  conversation: ReactNode;
  model: string;
  /** null: a compaction call with no rewrite to share a row with (no request followed it, or its rewrite was too small to count). */
  rewrite: Rewrite | null;
  call?: CompactionCall;
  /** The rewriting request and the request before it in the log, across a compaction; absent on a compaction call's own row. */
  request?: RequestView;
  before?: RequestView;
}

/** The rows of one conversation: each rewrite, with the call of the compaction before it on a compaction's row, and each call left over on a row of its own. */
function rowsOf(conversation: ReactNode, timelines: TimelineView[], calls: CompactionCallEntry[]): RewriteRow[] {
  const unshared = [...calls];
  const inLog = timelines.map((t) => [...t.requests].sort((a, b) => a.logIndex - b.logIndex));
  const rewrites = timelines.flatMap((t, i) =>
    t.requests.flatMap((r): RewriteRow[] => {
      if (!r.rewrite) return [];
      const before = r.logIndex > 0 ? inLog[i]?.[r.logIndex - 1] : inLog[i - 1]?.at(-1);
      const at = r.rewrite.cause === 'compaction' ? unshared.findIndex((e) => e.requestTs === r.ts) : -1;
      const shared = at >= 0 ? unshared.splice(at, 1)[0] : undefined;
      return [{ ts: r.ts, conversation, model: r.model, rewrite: r.rewrite, call: shared?.call, request: r, before }];
    }),
  );
  return [...rewrites, ...unshared.map((e): RewriteRow => ({ ts: e.ts, conversation, model: e.call.model, rewrite: null, call: e.call }))];
}

/** Every rewrite of the session and its subagent runs and every compaction call, earliest first, whatever the requests tables show. */
function rewriteRows(session: SessionView): RewriteRow[] {
  return [
    ...rowsOf('this session', session.timelines, session.compactionCalls),
    ...session.subagents.flatMap((run) => rowsOf(<RunName task={run.task} />, run.timelines, run.compactionCalls)),
  ].sort((a, b) => a.ts - b.ts);
}

/** One line for each cause present, as a person is told what to do about it: an unknown cause has one for each of its two reasons (Behaviour 33). */
function adviceLines(rows: RewriteRow[]): { key: string; name: string; advice: string }[] {
  const lines = new Map<string, { key: string; name: string; advice: string }>();
  for (const { rewrite } of rows) {
    if (!rewrite) continue;
    const advice = causeAdvice(rewrite.cause, rewrite.isDetailMissing);
    lines.set(advice, { key: advice, name: causeName(rewrite.cause), advice });
  }
  return [...lines.values()];
}

export function Rewrites({ session }: { session: SessionView }) {
  const rows = rewriteRows(session);
  if (rows.length === 0) return null;
  const lines = adviceLines(rows);
  return (
    <section className="panel">
      <h2>Rewrites</h2>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Time</th>
              <th>Conversation</th>
              <th>Rewrite cause</th>
              <th className="num">Rewritten tokens</th>
              <th className="num">Extra cost at API prices</th>
              <th>Copy</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <TipRow cols={6} key={`${row.ts}-${i}`}>
                <td data-label="Time">{formatTime(row.ts)}</td>
                <td data-label="Conversation">{row.conversation}</td>
                <td data-label="Rewrite cause">
                  {row.rewrite ? (
                    <CauseCell rewrite={row.rewrite} compaction={<CompactionCallCell call={row.call} prices={session.prices} />} />
                  ) : (
                    <>
                      {causeName('compaction')}
                      <CompactionCallCell call={row.call} prices={session.prices} />
                    </>
                  )}
                </td>
                <td className="num" data-label="Rewritten tokens">{row.rewrite ? formatTokens(row.rewrite.tokens) : '-'}</td>
                <td className="num" data-label="Extra cost at API prices">{row.rewrite ? <ExtraCostCell rewrite={row.rewrite} prices={session.prices} model={row.model} /> : '-'}</td>
                <td data-label="Copy">{row.rewrite && row.request && row.before && <CopyRewrite before={row.before} request={row.request} rewrite={row.rewrite} />}</td>
              </TipRow>
            ))}
          </tbody>
        </table>
      </div>
      {lines.length > 0 && (
        <ul className="advice-lines">
          {lines.map((line) => (
            <li key={line.key}>
              <strong>{line.name}.</strong> {line.advice}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

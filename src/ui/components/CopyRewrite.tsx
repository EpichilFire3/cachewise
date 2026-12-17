import { useState } from 'react';
import type { Rewrite } from '../../core/rewrites';
import type { RequestView } from '../../core/sessions';
import { formatTime } from '../../core/wording';
import { rewriteTable } from '../lib/rewriteTable';

interface CopyRewriteProps {
  before: RequestView;
  request: RequestView;
  rewrite: Rewrite;
}

/** Copies the rewrite as a two-row Markdown table; when the browser refuses the clipboard the table is shown in a text box to copy by hand (Failure 26). */
export function CopyRewrite({ before, request, rewrite }: CopyRewriteProps) {
  const [state, setState] = useState<{ kind: 'idle' } | { kind: 'copied' } | { kind: 'refused'; table: string }>({ kind: 'idle' });

  async function copy() {
    const table = rewriteTable(before, request, rewrite);
    try {
      await navigator.clipboard.writeText(table);
      setState({ kind: 'copied' });
    } catch {
      setState({ kind: 'refused', table });
    }
  }

  return (
    <>
      <button type="button" className="reveal" aria-label={`Copy the rewrite at ${formatTime(request.ts)} as a table`} onClick={copy}>
        Copy
      </button>
      {state.kind === 'copied' && <span role="status"> Copied</span>}
      {state.kind === 'refused' && (
        <label>
          <small>copy it by hand</small>
          <textarea readOnly rows={5} cols={60} value={state.table} onFocus={(e) => e.currentTarget.select()} />
        </label>
      )}
    </>
  );
}

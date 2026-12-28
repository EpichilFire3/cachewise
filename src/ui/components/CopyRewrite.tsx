import type { Rewrite } from '../../core/rewrites';
import type { RequestView } from '../../core/sessions';
import { formatDayTime } from '../../core/wording';
import { rewriteTable } from '../lib/rewriteTable';
import { useCopy } from '../lib/useCopy';
import { CopyByHand } from './CopyByHand';

interface CopyRewriteProps {
  before: RequestView;
  request: RequestView;
  rewrite: Rewrite;
}

/** Copies the rewrite as a two-row Markdown table; when the browser refuses the clipboard the table is shown in a text box to copy by hand (Failure 26). */
export function CopyRewrite({ before, request, rewrite }: CopyRewriteProps) {
  const [state, copy] = useCopy();

  return (
    <>
      <button type="button" className="reveal" aria-label={`Copy the rewrite at ${formatDayTime(request.ts)} as a table`} onClick={() => copy(rewriteTable(before, request, rewrite))}>
        Copy
      </button>
      {state.kind === 'copied' && <span role="status"> Copied</span>}
      {state.kind === 'refused' && <CopyByHand text={state.text} rows={5} cols={60} />}
    </>
  );
}

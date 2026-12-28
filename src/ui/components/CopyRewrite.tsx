import { useRef } from 'react';
import type { Rewrite } from '../../core/rewrites';
import type { RequestView } from '../../core/sessions';
import { formatDayTime } from '../../core/wording';
import { rewriteTable } from '../lib/rewriteTable';
import { useCopy } from '../lib/useCopy';
import { CopyByHand } from './CopyByHand';
import { CopyLabel } from './CopyLabel';

interface CopyRewriteProps {
  before: RequestView;
  request: RequestView;
  rewrite: Rewrite;
}

/** Copies the rewrite as a two-row Markdown table; when the browser refuses the clipboard the table is shown selected in a box to copy by hand (Failure 26). */
export function CopyRewrite({ before, request, rewrite }: CopyRewriteProps) {
  const [state, copy] = useCopy();
  const button = useRef<HTMLButtonElement>(null);
  const isCopied = state.kind === 'copied' && state.isFresh;

  return (
    <>
      <button
        type="button"
        ref={button}
        className="reveal with-icon"
        aria-label={isCopied ? undefined : `Copy the rewrite at ${formatDayTime(request.ts)} as a table`}
        onClick={() => copy(rewriteTable(before, request, rewrite))}
      >
        <CopyLabel idle="Copy" isCopied={isCopied} wordClass="reveal" />
      </button>
      <span className="sr-only" role="status">
        {isCopied && 'Copied'}
      </span>
      {state.kind === 'refused' && <CopyByHand key={state.attempt} text={state.text} rows={5} cols={60} anchor={button} />}
    </>
  );
}

import { useRef } from 'react';
import type { Rewrite } from '../../core/rewrites';
import type { RequestView } from '../../core/sessions';
import { rewriteTable } from '../lib/rewriteTable';
import { useCopy } from '../lib/useCopy';
import { CopyByHand } from './CopyByHand';
import { Icon } from './Icon';

interface CopyRewriteProps {
  before: RequestView;
  request: RequestView;
  rewrite: Rewrite;
}

/** Copies the re-read as a two-row Markdown table; when the browser refuses the clipboard the table is shown selected in a box to copy by hand (Failure 26). */
export function CopyRewrite({ before, request, rewrite }: CopyRewriteProps) {
  const [state, copy] = useCopy();
  const button = useRef<HTMLButtonElement>(null);
  const isCopied = state.kind === 'copied' && state.isFresh;
  const label = 'Copy these requests as Markdown';

  return (
    <>
      <button type="button" ref={button} className="icon-button" aria-label={label} title={label} onClick={() => copy(rewriteTable(before, request, rewrite))}>
        <Icon name={isCopied ? 'check' : 'copy'} />
      </button>
      <span className="sr-only" role="status">
        {isCopied && 'Copied'}
      </span>
      {state.kind === 'refused' && <CopyByHand key={state.attempt} text={state.text} rows={5} cols={60} anchor={button} />}
    </>
  );
}

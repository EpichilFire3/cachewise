import { useRef } from 'react';
import { useCopy } from '../lib/useCopy';
import { CopyByHand } from './CopyByHand';
import { CopyLabel } from './CopyLabel';

/** A path with its copy button; a refused clipboard shows it selected in a box to copy by hand. */
export function CopyPath({ path, label }: { path: string; label: string }) {
  const [state, copy] = useCopy();
  const button = useRef<HTMLButtonElement>(null);
  const isCopied = state.kind === 'copied' && state.isFresh;

  return (
    <>
      <code>{path}</code>{' '}
      <button type="button" ref={button} className="with-icon" aria-label={isCopied ? undefined : `Copy the ${label}`} onClick={() => void copy(path)}>
        <CopyLabel idle="Copy" isCopied={isCopied} />
      </button>
      <span className="sr-only" role="status">
        {isCopied && 'Copied'}
      </span>
      {state.kind === 'refused' && <CopyByHand key={state.attempt} text={state.text} rows={2} cols={60} anchor={button} />}
    </>
  );
}

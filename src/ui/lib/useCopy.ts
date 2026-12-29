import { useEffect, useRef, useState } from 'react';

/** How long a copy button shows that it copied. */
const COPIED_MS = 2000;

export type CopyState = { kind: 'idle' } | { kind: 'copied'; isFresh: boolean } | { kind: 'refused'; text: string; attempt: number };

/** The state of the last copy and the function that tries one. A copy stays `isFresh` for as long as its button says so; a browser that refuses the clipboard leaves the text in the state, to be shown for copying by hand. */
export function useCopy(): [CopyState, (text: string) => Promise<void>] {
  const [state, setState] = useState<CopyState>({ kind: 'idle' });

  const reset = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(reset.current), []);

  async function copy(text: string) {
    clearTimeout(reset.current);
    try {
      await navigator.clipboard.writeText(text);
      setState({ kind: 'copied', isFresh: true });
      reset.current = setTimeout(() => setState({ kind: 'copied', isFresh: false }), COPIED_MS);
    } catch {
      // Counted, so a caller can draw the box anew for every refusal, one thrown before any await included.
      setState((last) => ({ kind: 'refused', text, attempt: last.kind === 'refused' ? last.attempt + 1 : 1 }));
    }
  }

  return [state, copy];
}

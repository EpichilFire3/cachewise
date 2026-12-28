import { useEffect, useRef, useState } from 'react';

/** How long a copy button shows that it copied. */
const COPIED_MS = 2000;

export type CopyState = { kind: 'idle' } | { kind: 'copied' } | { kind: 'refused'; text: string };

/** The state of the last copy and the function that tries one: a browser that refuses the clipboard leaves the text in the state, to be shown for copying by hand. */
export function useCopy(): [CopyState, (text: string) => Promise<void>] {
  const [state, setState] = useState<CopyState>({ kind: 'idle' });

  const reset = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(reset.current), []);

  async function copy(text: string) {
    clearTimeout(reset.current);
    try {
      await navigator.clipboard.writeText(text);
      setState({ kind: 'copied' });
      reset.current = setTimeout(() => setState({ kind: 'idle' }), COPIED_MS);
    } catch {
      setState({ kind: 'refused', text });
    }
  }

  return [state, copy];
}

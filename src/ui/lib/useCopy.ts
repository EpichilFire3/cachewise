import { useState } from 'react';

export type CopyState = { kind: 'idle' } | { kind: 'copied' } | { kind: 'refused'; text: string };

/** The state of the last copy and the function that tries one: a browser that refuses the clipboard leaves the text in the state, to be shown for copying by hand. */
export function useCopy(): [CopyState, (text: string) => Promise<void>] {
  const [state, setState] = useState<CopyState>({ kind: 'idle' });

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setState({ kind: 'copied' });
    } catch {
      setState({ kind: 'refused', text });
    }
  }

  return [state, copy];
}

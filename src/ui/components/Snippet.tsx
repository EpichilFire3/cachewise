import { useCopy } from '../lib/useCopy';
import { CopyByHand } from './CopyByHand';

interface SnippetProps {
  text: string;
  /** What the text is, for the Copy button's name: several snippets share a screen. */
  label: string;
  /** False in the demo, whose snippets carry a port that is gone once the demo closes. */
  canCopy?: boolean;
}

/** A snippet to paste into Claude Code's settings, shown whole: it wraps, so no character is out of sight. The Copy button puts exactly `text` on the clipboard; a refused clipboard leaves it in a box to copy by hand. */
export function Snippet({ text, label, canCopy = true }: SnippetProps) {
  const [copy, press] = useCopy();

  return (
    <>
      <pre className="snippet">{text}</pre>
      {canCopy && (
        <p>
          <button type="button" aria-label={`Copy the ${label}`} onClick={() => void press(text)}>
            Copy
          </button>
          {copy.kind === 'copied' && <span role="status"> Copied</span>}
        </p>
      )}
      {copy.kind === 'refused' && (
        <div className="by-hand">
          <CopyByHand text={copy.text} rows={6} />
        </div>
      )}
    </>
  );
}

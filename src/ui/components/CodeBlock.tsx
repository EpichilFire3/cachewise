import { useEffect, useId, useRef } from 'react';
import { useCodeTab } from '../lib/codeTab';
import { useCopy } from '../lib/useCopy';
import { Icon } from './Icon';
import { Tabs } from './Tabs';

export const SETTINGS_PATH = '~/.claude/settings.json';
export const SETTINGS_PATH_WINDOWS = '%USERPROFILE%\\.claude\\settings.json';

const OS_TABS = [
  { id: 'posix', label: 'macOS / Linux' },
  { id: 'windows', label: 'Windows' },
] as const;

interface CodeBlockProps {
  /** What the text is, for the copy button's name: several blocks share a screen. */
  label: string;
  /** The file the text goes into, or where it is run. */
  file: string;
  text: string;
  /** The Windows form, when it differs: the block then has one tab for each. */
  windows?: { file: string; text: string };
  /** False in the demo, whose snippets carry a port that is gone once the demo closes. */
  canCopy?: boolean;
  /** The copy button is the screen's or card's primary control. */
  isPrimary?: boolean;
}

/** Every snippet and command: the lines keep their breaks and the block scrolls. The copy button puts exactly the shown text on the clipboard; a refused clipboard leaves it selected, to be copied by hand. */
export function CodeBlock({ label, file, text, windows, canCopy = true, isPrimary = false }: CodeBlockProps) {
  const [tab, setTab] = useCodeTab();
  const [copy, press] = useCopy();
  const code = useRef<HTMLPreElement>(null);
  const id = useId();
  const shown = windows && tab === 'windows' ? windows : { file, text };
  const isCopied = copy.kind === 'copied' && copy.isFresh;

  // Selecting is the DOM's, which only an effect can reach.
  useEffect(() => {
    if (copy.kind === 'refused' && code.current) window.getSelection()?.selectAllChildren(code.current);
  }, [copy]);

  return (
    <div className="code-block">
      <div className="code-head">
        {windows && <Tabs label={`Operating system of the ${label}`} tabs={OS_TABS} selected={tab} onSelect={setTab} panelId={id} />}
        <span className="code-file">{shown.file}</span>
        {canCopy && (
          <button type="button" className={isPrimary ? 'code-copy primary' : 'code-copy'} aria-label={isCopied ? undefined : `Copy the ${label}`} onClick={() => void press(shown.text)}>
            <Icon name={isCopied ? 'check' : 'copy'} />
            {isCopied && 'Copied'}
          </button>
        )}
      </div>
      <pre ref={code} id={id} tabIndex={0}>
        {shown.text}
      </pre>
      <p className="code-note" role="status">
        {copy.kind === 'refused' && 'Copy it by hand: it is selected.'}
        {isCopied && <span className="sr-only">Copied</span>}
      </p>
    </div>
  );
}

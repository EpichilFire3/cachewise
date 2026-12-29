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
  /** The file is a folder the command is run in: one line, cut from its left end. The block then keeps no room for a note. */
  isFolder?: boolean;
  /** The copy button is the screen's or card's primary control. */
  isPrimary?: boolean;
}

/** Every snippet and command: the lines keep their breaks and the block scrolls. The copy button puts exactly the shown text on the clipboard; a refused clipboard leaves it selected, to be copied by hand. */
export function CodeBlock({ label, file, text, windows, isFolder = false, isPrimary = false }: CodeBlockProps) {
  const [tab, setTab] = useCodeTab();
  const [copy, press] = useCopy();
  const code = useRef<HTMLPreElement>(null);
  const id = useId();
  const shown = windows && tab === 'windows' ? windows : { file, text };
  const isCopied = copy.kind === 'copied' && copy.isFresh;
  const isRefused = copy.kind === 'refused';

  // Selecting is the DOM's, which only an effect can reach.
  useEffect(() => {
    if (copy.kind === 'refused' && code.current) window.getSelection()?.selectAllChildren(code.current);
  }, [copy]);

  return (
    <div className="code-block">
      <div className="code-head">
        {windows && <Tabs label={`Operating system of the ${label}`} tabs={OS_TABS} selected={tab} onSelect={setTab} panelId={id} />}
        {isFolder ? (
          <span className="code-file code-folder">
            {/* Isolated, so the cut can fall at the left without the path's own characters reordering. */}
            <bdi dir="ltr">{shown.file}</bdi>
          </span>
        ) : (
          <span className="code-file">{shown.file}</span>
        )}
        <button type="button" className={isPrimary ? 'code-copy primary' : 'code-copy'} aria-label={isCopied ? undefined : `Copy the ${label}`} onClick={() => void press(shown.text)}>
          <Icon name={isCopied ? 'check' : 'copy'} />
          {isCopied && 'Copied'}
        </button>
      </div>
      <pre ref={code} id={id} tabIndex={0}>
        {shown.text}
      </pre>
      <p className={isFolder && !isRefused ? 'sr-only' : 'code-note'} role="status">
        {isRefused && 'Copy it by hand: it is selected.'}
        {isCopied && <span className="sr-only">Copied</span>}
      </p>
    </div>
  );
}

import { useId, useRef } from 'react';
import { resumeCommandOf, vsCodeAddressOf, type Client } from '../../core/continue';
import { useCopy } from '../lib/useCopy';
import { CodeBlock } from './CodeBlock';
import { CopyByHand } from './CopyByHand';
import { CopyLabel } from './CopyLabel';
import { Icon } from './Icon';

interface ReopenProps {
  id: string;
  /** The name Claude Code itself lists the session under. */
  name: string;
  /** The person's own name for the session in cachewise, where they gave one. */
  ownName?: string;
  /** The folder the resume command is run in; null: the log records none. */
  projectPath: string | null;
  client: Client;
  /** The control is the card's primary one. */
  isPrimary?: boolean;
}

const UNSAFE_NOTE = 'There is no resume command: this id holds characters a terminal could act on.';

/** What follows a quoted title so the person knows the session they named themselves. */
const aka = (name: string, ownName: string | undefined): string => (ownName === undefined || ownName === name ? '' : ` (named '${ownName}' here)`);

function CopyName({ name, ownName, isPrimary }: { name: string; ownName: string | undefined; isPrimary: boolean }) {
  const [copy, press] = useCopy();
  const button = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button type="button" ref={button} className={isPrimary ? 'with-icon primary' : 'with-icon'} onClick={() => void press(name)}>
        <CopyLabel idle="Copy session name" isCopied={copy.kind === 'copied' && copy.isFresh} />
      </button>
      <p>
        <small>
          Open the conversation named &apos;{name}&apos;{aka(name, ownName)} (phone: needs Remote Control on)
        </small>
      </p>
      {copy.kind === 'refused' && <CopyByHand key={copy.attempt} text={copy.text} rows={2} anchor={button} />}
    </>
  );
}

/** Reopen in a table row: one icon button that does the client's action in one press. */
export function RowReopen({ id, name, ownName, client }: Pick<ReopenProps, 'id' | 'name' | 'ownName' | 'client'>) {
  const [copy, press] = useCopy();
  const button = useRef<HTMLButtonElement>(null);
  const note = useId();
  const command = resumeCommandOf(id);
  const address = vsCodeAddressOf(id);
  const isCopied = copy.kind === 'copied' && copy.isFresh;
  const label = `Reopen ${name}`;

  if (client === 'vscode' && address !== null) {
    return (
      <>
        <a className="button icon-button" href={address} aria-label={label} aria-describedby={note}>
          <Icon name="rotate-ccw" label="Reopen" />
        </a>
        <span id={note} className="sr-only">
          or: Session history, then &apos;{name}&apos;{aka(name, ownName)}
        </span>
      </>
    );
  }
  const text = client === 'app' ? name : client === 'terminal' ? command : null;
  return (
    <>
      <button type="button" ref={button} className="icon-button" aria-label={label} aria-describedby={text === null ? note : undefined} disabled={text === null} onClick={() => text !== null && void press(text)}>
        <Icon name={isCopied ? 'check' : 'rotate-ccw'} label={isCopied ? 'Copied' : 'Reopen'} />
      </button>
      {text === null && (
        <span id={note} className="sr-only">
          {UNSAFE_NOTE}
        </span>
      )}
      <span className="sr-only" role="status">
        {isCopied && 'Copied'}
      </span>
      {copy.kind === 'refused' && <CopyByHand key={copy.attempt} text={copy.text} rows={2} anchor={button} />}
    </>
  );
}

/** The one control that takes a person back into a session, shaped by where they use Claude. */
export function Reopen({ id, name, ownName, projectPath, client, isPrimary = true }: ReopenProps) {
  const command = resumeCommandOf(id);
  const address = vsCodeAddressOf(id);
  return (
    <div className="reopen">
      {client === 'app' && <CopyName name={name} ownName={ownName} isPrimary={isPrimary} />}
      {client === 'terminal' && command !== null && (
        <CodeBlock
          label={`resume command of ${name}`}
          file={projectPath ?? 'Folder not recorded'}
          text={command}
          button={{ words: 'Copy command', name: `Copy command to resume ${name}` }}
          isPrimary={isPrimary}
        />
      )}
      {client === 'vscode' && (
        <>
          {address !== null && (
            <a className={isPrimary ? 'button primary' : 'button'} href={address}>
              Open in VS Code
            </a>
          )}
          <p>
            <small>
              or: Session history, then &apos;{name}&apos;{aka(name, ownName)}
            </small>
          </p>
        </>
      )}
      {client !== 'app' && command === null && <small>{UNSAFE_NOTE}</small>}
    </div>
  );
}

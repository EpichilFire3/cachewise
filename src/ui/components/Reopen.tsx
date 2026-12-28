import { useRef } from 'react';
import { resumeCommandOf, vsCodeAddressOf, type Client } from '../../core/continue';
import { useCopy } from '../lib/useCopy';
import { CodeBlock } from './CodeBlock';
import { CopyByHand } from './CopyByHand';
import { CopyLabel } from './CopyLabel';

interface ReopenProps {
  id: string;
  /** The name Claude Code itself lists the session under. */
  name: string;
  /** The folder the resume command is run in; null: the log records none. */
  projectPath: string | null;
  client: Client;
}

const UNSAFE_NOTE = 'There is no resume command: this id holds characters a terminal could act on.';

function CopyName({ name }: { name: string }) {
  const [copy, press] = useCopy();
  const button = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button type="button" ref={button} className="primary with-icon" onClick={() => void press(name)}>
        <CopyLabel idle="Copy session name" isCopied={copy.kind === 'copied' && copy.isFresh} />
      </button>
      <p>
        <small>Open the conversation named &apos;{name}&apos; (phone: needs Remote Control on)</small>
      </p>
      {copy.kind === 'refused' && <CopyByHand key={copy.attempt} text={copy.text} rows={2} anchor={button} />}
    </>
  );
}

/** The one control that takes a person back into a session, shaped by where they use Claude. */
export function Reopen({ id, name, projectPath, client }: ReopenProps) {
  const command = resumeCommandOf(id);
  const address = vsCodeAddressOf(id);
  return (
    <div className="reopen">
      {client === 'app' && <CopyName name={name} />}
      {client === 'terminal' && command !== null && <CodeBlock label={`resume command of ${name}`} file={projectPath ?? 'Folder not recorded'} text={command} isPrimary />}
      {client === 'vscode' && (
        <>
          {address !== null && (
            <a className="button primary" href={address}>
              Open in VS Code
            </a>
          )}
          <p>
            <small>or: Session history, then &apos;{name}&apos;</small>
          </p>
        </>
      )}
      {client !== 'app' && command === null && <small>{UNSAFE_NOTE}</small>}
    </div>
  );
}

import { useRef } from 'react';
import { markedName } from '../../core/marks';
import type { SessionSummary } from '../../server/app';
import { MarkButton } from './MarkButton';
import { NameTip } from './SessionTips';

/** A row's name: the person's own when there is one, with a "dropped" mark and an Undo beside a dropped session, after which the focus is on its name (Behaviour 26, 27). */
export function SessionNameCell({ session, onOpen }: { session: SessionSummary; onOpen: (id: string) => void }) {
  const name = useRef<HTMLButtonElement>(null);
  return (
    <td>
      <button type="button" ref={name} className="quiet link" onClick={() => onOpen(session.id)}>
        {markedName(session)}
      </button>{' '}
      <NameTip session={session} />
      {session.marks?.droppedAt !== undefined && (
        <>
          {' '}
          <small>dropped</small>{' '}
          <MarkButton ids={[session.id]} change={{ dropped: false }} onSaved={() => name.current?.focus()}>
            Undo
          </MarkButton>
        </>
      )}
    </td>
  );
}

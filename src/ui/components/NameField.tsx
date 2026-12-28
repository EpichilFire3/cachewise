import { useState } from 'react';
import type { ContinueSession } from '../../core/continue';
import { cleanName, NAME_MAX } from '../../core/marks';
import { sessionName } from '../../core/wording';
import { useChangeMarks } from '../api/history';

/** The person's own name for a session, in a field on its card: Enter saves, Escape cancels, an empty name removes it, and a name that could not be saved stays in the field (Behaviour 18, Failure 39, 40). */
export function NameField({ session, onClose }: { session: ContinueSession; onClose: () => void }) {
  const own = session.marks?.name ?? '';
  const [text, setText] = useState(own);
  const { mutate, isPending, error } = useChangeMarks();

  const save = () => {
    if (isPending) return;
    const name = cleanName(text);
    // Saving what is already there stores nothing, so an untouched field never stores the title.
    if (name === own) return onClose();
    mutate({ ids: [session.id], change: { name: name === '' ? null : name } }, { onSuccess: onClose });
  };

  return (
    <>
      <label>
        Name for this session{' '}
        <input
          type="text"
          autoFocus
          maxLength={NAME_MAX}
          value={text}
          placeholder={session.title ?? sessionName(session)}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') save();
            else if (e.key === 'Escape') onClose();
          }}
        />
      </label>{' '}
      <button type="button" className="primary" disabled={isPending} onClick={save}>
        Save
      </button>{' '}
      <button type="button" className="quiet" onClick={onClose}>
        Cancel
      </button>
      {error && (
        <span className="warn" role="alert">
          {' '}
          Could not save: {error.message}
        </span>
      )}
    </>
  );
}

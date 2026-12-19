import type { ReactNode, Ref } from 'react';
import type { MarkChange } from '../../core/marks';
import { useChangeMarks } from '../api/history';

interface MarkButtonProps {
  ids: string[];
  change: MarkChange;
  children: ReactNode;
  /** Runs once the change is saved and the screens have fetched it again, even when the press has taken this button off the page. */
  onSaved?: () => void;
  autoFocus?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

/** A button that saves one change of marks: disabled while it is saved, and a failure shows beside it with nothing else changed (Failure 39). */
export function MarkButton({ ids, change, children, onSaved, autoFocus, ref }: MarkButtonProps) {
  const { mutateAsync, isPending, error } = useChangeMarks();
  // A callback given to `mutate` is lost when the press moves the card and unmounts this button before the fetch ends; the promise is not.
  // The failure is shown from the mutation's own state, so the rejection needs nothing more.
  const press = () => void mutateAsync({ ids, change }).then(onSaved, () => undefined);
  return (
    <>
      <button type="button" ref={ref} autoFocus={autoFocus} disabled={isPending} onClick={press}>
        {children}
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

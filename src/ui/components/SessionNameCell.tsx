import { useRef } from 'react';
import { isDropped } from '../../core/continue';
import { markedName } from '../../core/marks';
import type { SessionSummary } from '../../server/app';
import { routeFragment } from '../lib/route';
import { MarkButton } from './MarkButton';

/** A row's name: the person's own when there is one, with an "Archived" mark and Restore beside an archived session, after which the focus is on its name (Behaviour 26, 27). */
export function SessionNameCell({ session }: { session: SessionSummary }) {
  const name = useRef<HTMLAnchorElement>(null);
  return (
    <td data-label="Session">
      <a ref={name} href={routeFragment({ name: 'session', id: session.id })}>
        {markedName(session)}
      </a>{' '}
      {isDropped(session) && (
        <>
          {' '}
          <small>Archived</small>{' '}
          <MarkButton ids={[session.id]} change={{ dropped: false }} onSaved={() => name.current?.focus()}>
            Restore
          </MarkButton>
        </>
      )}
    </td>
  );
}
